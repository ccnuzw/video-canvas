package prompts

import (
	_ "embed"
	"strconv"
	"strings"

	"video-canvas/internal/provider/pluginproto"
)

//go:embed admin.md
var admin string

// Admin 返回带当前插件准备请求上限和模型 JSON Schema 的后台提示词。
func Admin(schema []byte) string {
	prompt := strings.ReplaceAll(admin, "{{max_prepare_requests}}", strconv.Itoa(pluginproto.MaxPrepareRequests))
	return prompt + "\n<模型字段 Schema>\n" + string(schema) + "\n</模型字段 Schema>\n"
}
