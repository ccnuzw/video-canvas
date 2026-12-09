package repository_test

import (
	"archive/zip"
	"context"
	"database/sql"
	"errors"
	"io"
	"os"
	"strings"
	"testing"
	"time"

	"gorm.io/datatypes"

	"video-canvas/internal/model"
	"video-canvas/internal/pkg/errcode"
	"video-canvas/internal/provider"
	"video-canvas/internal/repository"
	"video-canvas/internal/service"
)

type archiveTestQueue struct{ err error }

func (q archiveTestQueue) EnqueueCanvasArchiveTx(context.Context, *sql.Tx, uint64) error {
	return q.err
}

type archiveTestAssets struct{ service.CanvasShareAssets }

func (archiveTestAssets) Open(_ context.Context, owner, id uint64) (*provider.AssetFile, error) {
	if owner != 7 {
		return nil, errcode.ErrAssetNotFound
	}
	return &provider.AssetFile{Asset: &model.Asset{Kind: "image", MimeType: "image/png", ByteSize: 1}, Body: io.NopCloser(strings.NewReader("a"))}, nil
}

type archiveTestStore map[string]string

func (s archiveTestStore) StoreArchive(_ context.Context, key string, body io.Reader, _ int64) (uint64, string, error) {
	data, err := io.ReadAll(body)
	s[key] = string(data)
	return 12, key, err
}

func (s archiveTestStore) OpenStored(_ context.Context, storageID uint64, key string) (io.ReadCloser, error) {
	if data, ok := s[key]; ok && storageID == 12 {
		return io.NopCloser(strings.NewReader(data)), nil
	}
	return nil, os.ErrNotExist
}

func (s archiveTestStore) DeleteStored(_ context.Context, _ uint64, key string) error {
	delete(s, key)
	return nil
}

func TestCanvasArchivePersistsAcrossServiceRestart(t *testing.T) {
	db := isolatedDB(t, &model.User{}, &model.CanvasProject{}, &model.CanvasViewer{}, &model.CanvasArchiveJob{})
	ctx := context.Background()
	canvas := model.CanvasProject{UserID: 7, Title: "选区", CoverAssetID: 43,
		PayloadJSON: datatypes.JSON(`{"nodes":[{"id":"image","type":"canvas","data":{"kind":"image","assetId":"41"}}],"edges":[]}`)}
	if err := db.Create(&canvas).Error; err != nil {
		t.Fatal(err)
	}
	store := archiveTestStore{}
	newService := func(queue archiveTestQueue) *service.CanvasShareService {
		return service.NewCanvasShareService(repository.NewCanvasShareRepository(db), archiveTestAssets{}, nil).
			WithArchivePersistence(repository.NewCanvasArchiveRepository(db), queue).WithArchiveStore(store)
	}
	req := service.CanvasArchiveRequest{Key: "420e3ad7-7323-4bac-a994-43d7dc23d466", Items: []service.CanvasArchiveItem{
		{AssetID: "41", Label: "当前画布"}, {AssetID: "42", Label: "同账号其他素材"}, {AssetID: "43", Label: "仅封面"},
	}}
	queueErr := errors.New("queue unavailable")
	if _, err := newService(archiveTestQueue{queueErr}).StartArchive(ctx, 7, canvas.ID, req); !errors.Is(err, queueErr) {
		t.Fatalf("failed enqueue must roll back: %v", err)
	}
	queued, err := newService(archiveTestQueue{}).StartArchive(ctx, 7, canvas.ID, req)
	if err != nil || queued.State != "queued" {
		t.Fatalf("expected queued receipt: %+v %v", queued, err)
	}
	resumed := newService(archiveTestQueue{})
	if _, err := resumed.StartArchive(ctx, 7, canvas.ID, req); err != nil {
		t.Fatalf("identical retry: %v", err)
	}
	if _, err := resumed.StartArchive(ctx, 7, canvas.ID, service.CanvasArchiveRequest{Key: req.Key, Items: req.Items[:1]}); err == nil {
		t.Fatal("a changed selection reused an existing receipt")
	}
	assertCanvasArchiveRecovery(t, resumed, repository.NewCanvasArchiveRepository(db), canvas.ID, req.Key)
}

func assertCanvasArchiveRecovery(t *testing.T, resumed *service.CanvasShareService, repo *repository.CanvasArchiveRepository, canvas uint64, key string) {
	t.Helper()
	ctx := context.Background()
	job, err := repo.ByKey(ctx, 7, canvas, key)
	if err != nil {
		t.Fatal(err)
	}
	first, err := repo.Claim(ctx, job.ID, 1)
	if err != nil || first == nil {
		t.Fatalf("first attempt could not claim the task: %+v %v", first, err)
	}
	if _, err := repo.Claim(ctx, job.ID, 2); err != nil {
		t.Fatal(err)
	}
	if err := repo.Progress(ctx, first, 1, []byte("[]"), []byte("[]")); !errors.Is(err, repository.ErrRevisionConflict) {
		t.Fatalf("stale attempt must stop reporting progress: %v", err)
	}
	if stale, err := repo.Claim(ctx, job.ID, 1); err != nil || stale != nil {
		t.Fatalf("stale attempt acquired the task: %+v %v", stale, err)
	}
	if status, err := resumed.ArchiveStatus(ctx, 7, canvas, key); err != nil || status.State != "running" {
		t.Fatalf("expected recovered running status: %+v %v", status, err)
	}
	if err := resumed.HandleCanvasArchiveAttempt(ctx, job.ID, 3, false); err != nil {
		t.Fatal(err)
	}
	status, err := resumed.ArchiveStatus(ctx, 7, canvas, key)
	if err != nil || status.State != "ready" || status.Processed != 3 || len(status.Included) != 1 || len(status.Failed) != 2 {
		t.Fatalf("unexpected persisted results: %+v %v", status, err)
	}
	file, err := resumed.OpenArchive(ctx, 7, canvas, key)
	if err != nil {
		t.Fatal(err)
	}
	defer os.Remove(file.Name())
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		t.Fatal(err)
	}
	archive, err := zip.NewReader(file, info.Size())
	if err != nil || len(archive.File) != 1 || archive.File[0].Name != "图片/当前画布.png" {
		t.Fatalf("unexpected ZIP entries: %+v %v", archive, err)
	}
}

func TestCanvasArchiveUsesViewerProjectionOnlyForSharedAccess(t *testing.T) {
	db := isolatedDB(t, &model.CanvasProject{}, &model.CanvasViewer{}, &model.CanvasArchiveJob{})
	ctx := context.Background()
	owner := model.User{Username: "owner", Password: "hash", Email: "owner@example.com"}
	if err := db.Create(&owner).Error; err != nil {
		t.Fatal(err)
	}
	viewer := model.User{Username: "viewer", Password: "hash", Email: "viewer@example.com"}
	if err := db.Create(&viewer).Error; err != nil {
		t.Fatal(err)
	}
	canvas := model.CanvasProject{UserID: owner.ID, Title: "共享选区", PayloadJSON: datatypes.JSON(`{
		"nodes":[{"id":"image","type":"canvas","data":{"kind":"image","assetId":"41","chatSessions":[{"assetId":"42"}]}}],"edges":[]}`)}
	if err := db.Create(&canvas).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.CanvasViewer{CanvasID: canvas.ID, UserID: viewer.ID}).Error; err != nil {
		t.Fatal(err)
	}
	repo := repository.NewCanvasArchiveRepository(db)
	archive := service.NewCanvasShareService(repository.NewCanvasShareRepository(db), archiveTestAssets{}, nil).
		WithArchivePersistence(repo, archiveTestQueue{}).WithArchiveStore(archiveTestStore{})
	req := service.CanvasArchiveRequest{Key: "420e3ad7-7323-4bac-a994-43d7dc23d466", Items: []service.CanvasArchiveItem{
		{AssetID: "41"}, {AssetID: "42"},
	}}
	for user, allowed := range map[uint64]string{owner.ID: `["41","42"]`, viewer.ID: `["41"]`} {
		if _, err := archive.StartArchive(ctx, user, canvas.ID, req); err != nil {
			t.Fatalf("user %d: %v", user, err)
		}
		job, err := repo.ByKey(ctx, user, canvas.ID, req.Key)
		if err != nil || !jsonEqual(job.AllowedIDs, allowed) {
			t.Fatalf("user %d: expected allowed assets %s, got %+v %v", user, allowed, job, err)
		}
	}
}

func TestCanvasArchiveExpiresPersistedReceipt(t *testing.T) {
	db := isolatedDB(t, &model.CanvasProject{}, &model.CanvasViewer{}, &model.CanvasArchiveJob{})
	ctx := context.Background()
	canvas := model.CanvasProject{UserID: 7, Title: "过期", PayloadJSON: datatypes.JSON(`{"nodes":[],"edges":[]}`)}
	if err := db.Create(&canvas).Error; err != nil {
		t.Fatal(err)
	}
	job := model.CanvasArchiveJob{CanvasID: canvas.ID, OwnerID: 7, UserID: 7, RequestKey: "expired", State: "ready",
		Items: []byte("[]"), AllowedIDs: []byte("[]"), Included: []byte("[]"), Failed: []byte("[]"),
		StorageID: 12, ArchiveKey: "expired.zip", ExpiresAt: time.Now().Add(-time.Minute)}
	if err := db.Create(&job).Error; err != nil {
		t.Fatal(err)
	}
	store := archiveTestStore{job.ArchiveKey: "expired"}
	archive := service.NewCanvasShareService(repository.NewCanvasShareRepository(db), archiveTestAssets{}, nil).
		WithArchivePersistence(repository.NewCanvasArchiveRepository(db), archiveTestQueue{}).WithArchiveStore(store)
	if status, err := archive.ArchiveStatus(ctx, 7, canvas.ID, job.RequestKey); err != nil || status.State != "expired" {
		t.Fatalf("expired archive status: %+v %v", status, err)
	}
	if file, err := archive.OpenArchive(ctx, 7, canvas.ID, job.RequestKey); err == nil {
		file.Close()
		os.Remove(file.Name())
		t.Fatal("expired archive was downloadable")
	}
}

// cancelAfterStore 在 ZIP 写进存储后立刻取消上下文，模拟 worker 在上传完成与写任务状态之间超时或被停掉。
type cancelAfterStore struct {
	archiveTestStore
	cancel context.CancelFunc
}

func (s cancelAfterStore) StoreArchive(ctx context.Context, key string, body io.Reader, size int64) (uint64, string, error) {
	id, stored, err := s.archiveTestStore.StoreArchive(ctx, key, body, size)
	s.cancel()
	return id, stored, err
}

// ZIP 已经上传、任务状态却没写成功（不是版本冲突）时，已上传的 ZIP 没有任何记录指向它，必须当场删掉，
// 否则重试会再传一份新 key 的 ZIP，两份都永远回收不了。
func TestCanvasArchiveDeletesStoredZipWhenFinishFails(t *testing.T) {
	db := isolatedDB(t, &model.User{}, &model.CanvasProject{}, &model.CanvasViewer{}, &model.CanvasArchiveJob{})
	canvas := model.CanvasProject{UserID: 7, Title: "选区",
		PayloadJSON: datatypes.JSON(`{"nodes":[{"id":"image","type":"canvas","data":{"kind":"image","assetId":"41"}}],"edges":[]}`)}
	if err := db.Create(&canvas).Error; err != nil {
		t.Fatal(err)
	}
	store := archiveTestStore{}
	attemptCtx, cancel := context.WithCancel(context.Background())
	defer cancel()
	archive := service.NewCanvasShareService(repository.NewCanvasShareRepository(db), archiveTestAssets{}, nil).
		WithArchivePersistence(repository.NewCanvasArchiveRepository(db), archiveTestQueue{}).
		WithArchiveStore(cancelAfterStore{archiveTestStore: store, cancel: cancel})
	req := service.CanvasArchiveRequest{Key: "420e3ad7-7323-4bac-a994-43d7dc23d466",
		Items: []service.CanvasArchiveItem{{AssetID: "41", Label: "当前画布"}}}
	if _, err := archive.StartArchive(context.Background(), 7, canvas.ID, req); err != nil {
		t.Fatal(err)
	}
	job, err := repository.NewCanvasArchiveRepository(db).ByKey(context.Background(), 7, canvas.ID, req.Key)
	if err != nil {
		t.Fatal(err)
	}

	if err := archive.HandleCanvasArchiveAttempt(attemptCtx, job.ID, 1, false); err == nil {
		t.Fatal("状态写入失败应返回错误，交给队列重试")
	}
	if len(store) != 0 {
		t.Fatalf("已上传的 ZIP 成了孤儿对象，仍留着 %d 个", len(store))
	}
}
