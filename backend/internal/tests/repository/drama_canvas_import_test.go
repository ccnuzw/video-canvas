package repository_test

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"sync"
	"testing"

	"gorm.io/gorm"

	"video-canvas/internal/model"
	"video-canvas/internal/pkg/errcode"
	"video-canvas/internal/repository"
	"video-canvas/internal/service"
)

type importTestQueue struct{ err error }

func (queue importTestQueue) EnqueueDramaCanvasImportTx(context.Context, *sql.Tx, uint64) error {
	return queue.err
}

func TestDramaCanvasImportPublishesIndependentSnapshot(t *testing.T) {
	db, importer, source := importTestProject(t, importTestQueue{})
	ctx := context.Background()
	request := previewImport(t, importer, source)
	var jobs [2]*service.DramaCanvasImportView
	var failures [2]error
	var workers sync.WaitGroup
	for index := range jobs {
		workers.Go(func() { jobs[index], failures[index] = importer.Create(ctx, source.UserID, source.ID, request) })
	}
	workers.Wait()
	if failures[0] != nil || failures[1] != nil || jobs[0].ID != jobs[1].ID {
		t.Fatalf("same request must return one receipt: %v, %v (%+v)", failures[0], failures[1], jobs)
	}
	job := jobs[0]
	if err := db.Model(source).Update("outline_md", "修改后的大纲").Error; err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := importer.HandleDramaCanvasImport(ctx, uint64(job.ID), false); err != nil {
			t.Fatal(err)
		}
	}
	result, err := importer.Create(ctx, source.UserID, source.ID, request)
	if err != nil || result.Status != "succeeded" || result.CanvasID == 0 || uint64(result.CanvasID) == source.CanvasID {
		t.Fatalf("expected one independently published canvas: %+v %v", result, err)
	}
	assertImportCanvas(t, db, uint64(result.CanvasID))
	request.Title = "另一份"
	_, err = importer.Create(ctx, source.UserID, source.ID, request)
	assertImportCode(t, err, errcode.ErrDramaImportKey)
	request.RequestKey += "-new"
	_, err = importer.Create(ctx, source.UserID, source.ID, request)
	assertImportCode(t, err, errcode.ErrDramaImportChanged)
	_, err = importer.Preview(ctx, source.UserID+1, source.ID, request.DramaCanvasImportScope)
	assertImportCode(t, err, errcode.ErrDramaNotFound)
}

func TestDramaCanvasImportRollsBackFailedEnqueue(t *testing.T) {
	queueErr := errors.New("queue unavailable")
	db, importer, source := importTestProject(t, importTestQueue{err: queueErr})
	request := previewImport(t, importer, source)
	_, err := importer.Create(context.Background(), source.UserID, source.ID, request)
	if !errors.Is(err, queueErr) {
		t.Fatalf("expected enqueue error: %v", err)
	}
	var count int64
	if err := db.Model(&model.DramaCanvasImport{}).Count(&count).Error; err != nil || count != 0 {
		t.Fatalf("failed enqueue must roll back receipt: %d %v", count, err)
	}
}

func importTestProject(t *testing.T, queue importTestQueue) (*gorm.DB, *service.DramaCanvasImportService, *model.DramaProject) {
	t.Helper()
	db := isolatedDB(t, &model.CanvasProject{}, &model.DramaProject{}, &model.DramaEpisode{},
		&model.DramaScriptCharacter{}, &model.DramaScriptLocation{}, &model.DramaScene{}, &model.DramaSegment{},
		&model.DramaEpisodeTimeline{}, &model.DramaJob{}, &model.DramaCanvasImport{}, &model.Asset{})
	source := &model.DramaProject{UserID: 7, Title: "试拍", OutlineMD: "创建时的大纲", SourceText: "原始文稿", Revision: 1}
	if err := repository.NewDramaRepository(db).InsertProject(context.Background(), source); err != nil {
		t.Fatal(err)
	}
	repo := repository.NewDramaCanvasImportRepository(db)
	repo.SetEnqueuer(queue)
	return db, service.NewDramaCanvasImportService(repo, "test-secret", func(key string) string { return "/files/" + key }), source
}

func previewImport(t *testing.T, importer *service.DramaCanvasImportService, source *model.DramaProject) model.CreateDramaCanvasImportReq {
	t.Helper()
	scope := model.DramaCanvasImportScope{}
	preview, err := importer.Preview(context.Background(), source.UserID, source.ID, scope)
	if err != nil || preview.Report.Gaps == nil || preview.Report.Pending == nil || preview.Report.ScopeOmissions == nil {
		t.Fatalf("expected a JSON-array report: %+v %v", preview, err)
	}
	return model.CreateDramaCanvasImportReq{DramaCanvasImportScope: scope, Title: "独立画布", RequestKey: "same-request-key",
		ReportDigest: preview.ReportDigest, PreviewToken: preview.PreviewToken}
}

func assertImportCanvas(t *testing.T, db *gorm.DB, canvasID uint64) {
	t.Helper()
	var canvas model.CanvasProject
	if err := db.First(&canvas, canvasID).Error; err != nil {
		t.Fatal(err)
	}
	payload := string(canvas.PayloadJSON)
	if canvas.DramaID != nil || canvas.Revision != 1 || !strings.Contains(payload, "创建时的大纲") || !strings.Contains(payload, "原始文稿") || strings.Contains(payload, "修改后的大纲") {
		t.Fatalf("canvas should keep its accepted source snapshot: %s", payload)
	}
}

func assertImportCode(t *testing.T, err error, want *errcode.Error) {
	t.Helper()
	var business *errcode.Error
	if !errors.As(err, &business) || business.Code != want.Code {
		t.Fatalf("expected %d, got %v", want.Code, err)
	}
}
