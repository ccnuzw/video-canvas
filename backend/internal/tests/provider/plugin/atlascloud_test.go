package plugin_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"video-canvas/internal/provider"
	"video-canvas/internal/provider/modelcfg"
	"video-canvas/internal/provider/plugin"
	"video-canvas/internal/provider/pluginmeta"
	"video-canvas/internal/provider/pluginrunner"
	"video-canvas/plugins"
)

// atlascloudEnv 用真实 runner 预检并装载内置 atlascloud-image.js / atlascloud-video.js，元数据取自预检结果。
type atlascloudEnv struct {
	exec *plugin.Executor
	meta *pluginmeta.Meta
	sha  string
	key  string
}

func newAtlasCloudEnv(t *testing.T, key string, mod func(*plugin.Options)) *atlascloudEnv {
	t.Helper()
	src, err := plugins.Source(key)
	if err != nil {
		t.Fatal(err)
	}
	code := string(src)
	runner := plugin.NewInProcessRunnerClient(pluginrunner.NewServer(pluginrunner.Options{}).Handler())
	pre, err := runner.Precheck(context.Background(), code)
	if err != nil {
		t.Fatal(err)
	}
	if !pre.OK {
		t.Fatalf("内置 %s.js 预检没有通过：%+v", key, pre.Issues)
	}
	meta, err := pluginmeta.Parse(pre.Meta)
	if err != nil {
		t.Fatal(err)
	}
	opts := plugin.Options{Runner: runner, Codes: codeStore{"code": code}, Secrets: secretResolver{value: "sk-atlas"}, IPAllowed: allowLoopback}
	if mod != nil {
		mod(&opts)
	}
	return &atlascloudEnv{exec: plugin.New(opts), meta: meta, sha: pre.SHA256, key: key}
}

func (e *atlascloudEnv) snapshot(baseURL, kind, upstream string) *provider.Snapshot {
	caps := modelcfg.Capabilities{
		Ops:    []string{modelcfg.OpT2I, modelcfg.OpI2I, modelcfg.OpT2V, modelcfg.OpI2V},
		Refs:   modelcfg.Refs{Image: modelcfg.RefSpec{On: true, Max: 4, MaxMB: 10}},
		Prompt: modelcfg.PromptSpec{MaxLength: 10000},
	}
	return &provider.Snapshot{
		Model: provider.ModelSnapshot{Key: "m", Kind: kind, UpstreamModel: upstream, Capabilities: caps},
		Channel: provider.ChannelSnapshot{
			Key: "atlas-main", PluginKey: e.key, PluginVersionID: 1, BaseURL: baseURL,
		},
		Plugin:          provider.PluginSnapshot{Key: e.key, Version: e.meta.Version, SHA256: e.sha, Meta: *e.meta},
		ModelRevisionID: 1,
	}
}

func (e *atlascloudEnv) kind() string {
	if e.key == "atlascloud-video" {
		return "video"
	}
	return "image"
}

func (e *atlascloudEnv) submit(t *testing.T, snap *provider.Snapshot, input map[string]any) (*provider.SubmitResult, error) {
	t.Helper()
	return e.exec.Submit(context.Background(), snap, provider.SubmitInput{Task: provider.TaskRef{ID: 1, UserID: 9}, Input: input})
}

type atlascloudReq struct {
	Method, Path, Auth string
	Body               map[string]any
}

type atlascloudUp struct {
	mu      sync.Mutex
	reqs    []atlascloudReq
	handler func(w http.ResponseWriter, r *http.Request)
}

func (u *atlascloudUp) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	raw, _ := io.ReadAll(r.Body)
	body := map[string]any{}
	_ = json.Unmarshal(raw, &body)
	u.mu.Lock()
	u.reqs = append(u.reqs, atlascloudReq{r.Method, r.URL.Path, r.Header.Get("Authorization"), body})
	u.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	u.handler(w, r)
}

func (u *atlascloudUp) last() atlascloudReq {
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.reqs[len(u.reqs)-1]
}

func atlascloudStatic(status int, body string) *httptest.Server {
	return httptest.NewServer(&atlascloudUp{handler: func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}})
}

// 实测的提交响应：data.id + status=processing，outputs 为 null。
const atlascloudProcessing = `{"code":200,"message":"","data":{"id":"p-1","model":"m","outputs":null,"status":"processing","error":""}}`

// 图片提交：POST /api/v1/model/generateImage，带 Bearer；model / prompt / 尺寸 / 数量 / 种子照传，参考图按 images 数组传签名 URL。
func TestAtlasCloudImageSubmit(t *testing.T) {
	up := &atlascloudUp{handler: func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(atlascloudProcessing)) }}
	srv := httptest.NewServer(up)
	defer srv.Close()
	assets := &fakeAssets{userID: 9, files: map[uint64][]byte{5: []byte("a")}}
	env := newAtlasCloudEnv(t, "atlascloud-image", func(o *plugin.Options) { o.Assets = assets })
	snap := env.snapshot(srv.URL, "image", "openai/gpt-image-2/edit")
	sub, err := env.submit(t, snap, map[string]any{
		"prompt": "把苹果换成橙子", "op": "i2i", "images": []uint64{5}, "size": "1024*1024", "count": float64(2), "seed": float64(7),
	})
	if err != nil {
		t.Fatal(err)
	}
	if sub.ProviderTaskID != "p-1" || sub.Immediate != nil {
		t.Fatalf("提交结果不符：%+v", sub)
	}
	got := up.last()
	if got.Method != "POST" || got.Path != "/api/v1/model/generateImage" || got.Auth != "Bearer sk-atlas" {
		t.Fatalf("请求不符：%+v", got)
	}
	imgs, _ := got.Body["images"].([]any)
	if got.Body["model"] != "openai/gpt-image-2/edit" || got.Body["prompt"] != "把苹果换成橙子" || got.Body["size"] != "1024*1024" ||
		got.Body["num_images"] != float64(2) || got.Body["seed"] != float64(7) || len(imgs) != 1 || imgs[0] != "https://cdn.example.com/a.png" {
		t.Fatalf("请求体不符：%v", got.Body)
	}
}

// 图片轮询：GET /api/v1/model/prediction/{id}；processing → running，completed → 成功并取 outputs 里的地址。
func TestAtlasCloudImageQueryLifecycle(t *testing.T) {
	var polls int
	up := &atlascloudUp{}
	up.handler = func(w http.ResponseWriter, r *http.Request) {
		polls++
		if polls == 1 {
			_, _ = w.Write([]byte(atlascloudProcessing))
			return
		}
		_, _ = w.Write([]byte(`{"code":200,"message":"success","data":{"id":"p-1","outputs":["https://cdn.example.com/x.jpeg"],"status":"completed","error":""}}`))
	}
	srv := httptest.NewServer(up)
	defer srv.Close()
	env := newAtlasCloudEnv(t, "atlascloud-image", nil)
	snap := env.snapshot(srv.URL, "image", "black-forest-labs/flux-schnell")
	ref := provider.TaskRef{ID: 1, UserID: 9, ProviderTaskID: "p-1"}
	q1, err := env.exec.Query(context.Background(), snap, ref)
	if err != nil || q1.Status != provider.StatusRunning {
		t.Fatalf("应进行中：%+v %v", q1, err)
	}
	q2, err := env.exec.Query(context.Background(), snap, ref)
	if err != nil || q2.Status != provider.StatusSucceeded || len(q2.Outputs) != 1 {
		t.Fatalf("应成功：%+v %v", q2, err)
	}
	if o := q2.Outputs[0]; o.URL != "https://cdn.example.com/x.jpeg" || o.MediaType != "image" {
		t.Fatalf("产物不符：%+v", o)
	}
	if got := up.last(); got.Method != "GET" || got.Path != "/api/v1/model/prediction/p-1" || got.Auth != "Bearer sk-atlas" {
		t.Fatalf("轮询请求不符：%+v", got)
	}
}

// 视频提交：POST /api/v1/model/generateVideo；时长 / 比例 / 分辨率 / 音频照传，两张参考图分别是首帧 image 与尾帧 last_image。
func TestAtlasCloudVideoSubmit(t *testing.T) {
	up := &atlascloudUp{handler: func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(atlascloudProcessing)) }}
	srv := httptest.NewServer(up)
	defer srv.Close()
	assets := &fakeAssets{userID: 9, files: map[uint64][]byte{5: []byte("a"), 6: []byte("b")}}
	env := newAtlasCloudEnv(t, "atlascloud-video", func(o *plugin.Options) { o.Assets = assets })
	snap := env.snapshot(srv.URL, "video", "google/veo3.1-fast/image-to-video")
	sub, err := env.submit(t, snap, map[string]any{
		"prompt": "镜头推近", "op": "i2v", "images": []uint64{5, 6}, "duration": float64(8),
		"aspect_ratio": "16:9", "resolution": "720p", "generate_audio": false,
	})
	if err != nil {
		t.Fatal(err)
	}
	if sub.ProviderTaskID != "p-1" || sub.Immediate != nil {
		t.Fatalf("提交结果不符：%+v", sub)
	}
	got := up.last()
	if got.Method != "POST" || got.Path != "/api/v1/model/generateVideo" || got.Auth != "Bearer sk-atlas" {
		t.Fatalf("请求不符：%+v", got)
	}
	b := got.Body
	if b["model"] != "google/veo3.1-fast/image-to-video" || b["prompt"] != "镜头推近" || b["duration"] != float64(8) ||
		b["aspect_ratio"] != "16:9" || b["resolution"] != "720p" || b["generate_audio"] != false ||
		b["image"] != "https://cdn.example.com/a.png" || b["last_image"] != "https://cdn.example.com/a.png" {
		t.Fatalf("请求体不符：%v", b)
	}

	// 文生视频不带参考图字段
	if _, err := env.submit(t, env.snapshot(srv.URL, "video", "bytedance/seedance-v1-pro-fast/text-to-video"), map[string]any{"prompt": "x"}); err != nil {
		t.Fatal(err)
	}
	if _, has := up.last().Body["image"]; has {
		t.Fatalf("文生视频不应带 image：%v", up.last().Body)
	}
}

// 视频轮询成功：产物是视频地址。
func TestAtlasCloudVideoQuerySucceeded(t *testing.T) {
	srv := atlascloudStatic(200, `{"code":200,"data":{"id":"p-2","outputs":["https://cdn.example.com/v.mp4"],"status":"completed"}}`)
	defer srv.Close()
	env := newAtlasCloudEnv(t, "atlascloud-video", nil)
	q, err := env.exec.Query(context.Background(), env.snapshot(srv.URL, "video", "m"), provider.TaskRef{ID: 1, ProviderTaskID: "p-2"})
	if err != nil || q.Status != provider.StatusSucceeded || len(q.Outputs) != 1 || q.Outputs[0].MediaType != "video" {
		t.Fatalf("应成功：%+v %v", q, err)
	}
}

// 查询失败：failed 带原文，审核 / 余额归类；成功但没有地址、未知状态判失败。
func TestAtlasCloudQueryFailed(t *testing.T) {
	cases := []struct {
		name, body string
		class      provider.ErrorClass
	}{
		{"审核", `{"code":200,"data":{"id":"x","status":"failed","error":"NSFW content detected"}}`, provider.ClassModeration},
		{"余额", `{"code":200,"data":{"id":"x","status":"failed","error":"insufficient balance"}}`, provider.ClassProviderBalance},
		{"其它", `{"code":200,"data":{"id":"x","status":"failed","error":"invalid size"}}`, provider.ClassTerminal},
		{"成功无地址", `{"code":200,"data":{"id":"x","status":"completed","outputs":null}}`, provider.ClassTerminal},
		{"未知状态", `{"code":200,"data":{"id":"x","status":"weird"}}`, provider.ClassTerminal},
	}
	for _, key := range []string{"atlascloud-image", "atlascloud-video"} {
		env := newAtlasCloudEnv(t, key, nil)
		for _, tc := range cases {
			t.Run(key+"/"+tc.name, func(t *testing.T) {
				srv := atlascloudStatic(200, tc.body)
				defer srv.Close()
				q, err := env.exec.Query(context.Background(), env.snapshot(srv.URL, env.kind(), "m"), provider.TaskRef{ID: 1, ProviderTaskID: "x"})
				if err != nil {
					t.Fatal(err)
				}
				if q.Status != provider.StatusFailed || q.ErrorClass != tc.class || q.ErrorMessage == "" {
					t.Fatalf("失败结果不符：%+v", q)
				}
			})
		}
	}
}

// 提交即完成（如上游开了同步模式）直接返回 immediate；没有 data.id 也没有错误信息是插件级失败。
func TestAtlasCloudSubmitResponses(t *testing.T) {
	env := newAtlasCloudEnv(t, "atlascloud-image", nil)
	done := atlascloudStatic(200, `{"code":200,"data":{"id":"p-3","outputs":["https://cdn.example.com/y.png"],"status":"completed"}}`)
	defer done.Close()
	sub, err := env.submit(t, env.snapshot(done.URL, "image", "m"), map[string]any{"prompt": "x"})
	if err != nil || sub.Immediate == nil || sub.Immediate.Status != provider.StatusSucceeded || sub.ProviderTaskID != "p-3" {
		t.Fatalf("提交即完成应返回 immediate：%+v %v", sub, err)
	}
	empty := atlascloudStatic(200, `{}`)
	defer empty.Close()
	_, err = env.submit(t, env.snapshot(empty.URL, "image", "m"), map[string]any{"prompt": "x"})
	var pe *provider.Error
	if !errors.As(err, &pe) || !pe.PluginFault {
		t.Fatalf("没有 data.id 应是插件级失败：%v", err)
	}
}

// HTTP 非 2xx：Atlas 的 {code,msg} 原文给用户；Key 无效 / 模型不存在终止，余额不足、限流与 5xx 分别归类。
func TestAtlasCloudClassifyHTTPErrors(t *testing.T) {
	cases := []struct {
		name   string
		status int
		body   string
		class  provider.ErrorClass
	}{
		{"Key 无效", 401, `{"code":401,"msg":"unauthorized"}`, provider.ClassTerminal},
		{"模型不存在", 400, `{"code":400,"msg":"not found"}`, provider.ClassTerminal},
		{"余额不足", 402, `{"code":402,"msg":"insufficient balance"}`, provider.ClassProviderBalance},
		{"限流", 429, `{"code":429,"msg":"too many requests"}`, provider.ClassRetryable},
		{"5xx", 502, `bad gateway`, provider.ClassRetryable},
	}
	for _, key := range []string{"atlascloud-image", "atlascloud-video"} {
		env := newAtlasCloudEnv(t, key, nil)
		for _, tc := range cases {
			t.Run(key+"/"+tc.name, func(t *testing.T) {
				srv := atlascloudStatic(tc.status, tc.body)
				defer srv.Close()
				_, err := env.submit(t, env.snapshot(srv.URL, env.kind(), "m"), map[string]any{"prompt": "x"})
				if err == nil || provider.ClassOf(err) != tc.class {
					t.Fatalf("分类应是 %s：%v", tc.class, err)
				}
			})
		}
	}
}
