package queue

import (
	"context"
	"database/sql"
	"time"

	"github.com/riverqueue/river"

	"video-canvas/internal/pkg/idcodec"
	"video-canvas/internal/pkg/logger"
)

const canvasArchiveQueue = "canvas_archive"

// CanvasArchiveHandler 处理一个选区打包任务的尝试。
type CanvasArchiveHandler interface {
	HandleCanvasArchiveAttempt(context.Context, uint64, int, bool) error
}

type canvasArchiveArgs struct {
	JobID uint64 `json:"job_id"`
}

func (canvasArchiveArgs) Kind() string { return canvasArchiveQueue }
func (args canvasArchiveArgs) RunRef() logger.RunRef {
	return logger.RunRef{Kind: canvasArchiveQueue, ID: idcodec.Encode(args.JobID)}
}
func (canvasArchiveArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: canvasArchiveQueue, MaxAttempts: jobMaxAttempts, UniqueOpts: river.UniqueOpts{ByArgs: true, ByState: liveStates}}
}

type canvasArchiveWorker struct {
	river.WorkerDefaults[canvasArchiveArgs]
	rt *Runtime
}

func (worker *canvasArchiveWorker) Timeout(*river.Job[canvasArchiveArgs]) time.Duration {
	return 6 * time.Minute
}
func (worker *canvasArchiveWorker) Work(ctx context.Context, job *river.Job[canvasArchiveArgs]) error {
	if !worker.rt.gate.tryAcquire() {
		return river.JobSnooze(time.Second)
	}
	defer worker.rt.gate.release()
	return worker.rt.cfg.CanvasArchive.HandleCanvasArchiveAttempt(ctx, job.Args.JobID, job.Attempt, job.Attempt >= job.MaxAttempts)
}

// EnqueueCanvasArchiveTx 在任务收据事务内提交打包任务。
func (rt *Runtime) EnqueueCanvasArchiveTx(ctx context.Context, tx *sql.Tx, id uint64) error {
	if rt.cfg.CanvasArchive == nil {
		return nil
	}
	_, err := rt.client.InsertTx(ctx, tx, canvasArchiveArgs{JobID: id}, withRequestMeta(ctx, nil))
	return err
}

type canvasArchiveCleanupArgs struct{}

func (canvasArchiveCleanupArgs) Kind() string { return "canvas_archive_cleanup" }

func (canvasArchiveCleanupArgs) RunRef() logger.RunRef { return logger.RunRef{Kind: RunKindSystem} }

func (canvasArchiveCleanupArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: canvasArchiveQueue, UniqueOpts: river.UniqueOpts{ByArgs: true, ByState: liveStates}}
}

type canvasArchiveCleaner interface{ CleanupCanvasArchives(context.Context) error }

type canvasArchiveCleanupWorker struct {
	river.WorkerDefaults[canvasArchiveCleanupArgs]
	cleaner canvasArchiveCleaner
}

func (worker *canvasArchiveCleanupWorker) Work(ctx context.Context, _ *river.Job[canvasArchiveCleanupArgs]) error {
	return worker.cleaner.CleanupCanvasArchives(ctx)
}

func registerCanvasArchiveCleanup(cfg *river.Config, workers *river.Workers, handler CanvasArchiveHandler) {
	cleaner, ok := handler.(canvasArchiveCleaner)
	if !ok {
		return
	}
	AddWorker(workers, &canvasArchiveCleanupWorker{cleaner: cleaner})
	cfg.PeriodicJobs = append(cfg.PeriodicJobs, river.NewPeriodicJob(river.PeriodicInterval(5*time.Minute),
		func() (river.JobArgs, *river.InsertOpts) { return canvasArchiveCleanupArgs{}, nil },
		&river.PeriodicJobOpts{ID: "canvas_archive_cleanup", RunOnStart: true}))
}
