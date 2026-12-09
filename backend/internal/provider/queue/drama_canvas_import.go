package queue

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/riverqueue/river"

	"video-canvas/internal/pkg/idcodec"
	"video-canvas/internal/pkg/logger"
)

const dramaCanvasImportQueue = "drama_canvas_import"

// DramaCanvasImportHandler 发布已经受理的短剧转画布快照。
type DramaCanvasImportHandler interface {
	HandleDramaCanvasImport(context.Context, uint64, bool) error
}

// DramaCanvasImportArgs 定位需要发布的收据。
type DramaCanvasImportArgs struct {
	JobID uint64 `json:"job_id"`
}

// Kind returns the stable River job kind.
func (DramaCanvasImportArgs) Kind() string { return dramaCanvasImportQueue }

// RunRef returns a redacted identifier for structured worker logs.
func (args DramaCanvasImportArgs) RunRef() logger.RunRef {
	return logger.RunRef{Kind: dramaCanvasImportQueue, ID: idcodec.Encode(args.JobID)}
}

// InsertOpts makes delivery unique while an import is in a live queue state.
func (DramaCanvasImportArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: dramaCanvasImportQueue, MaxAttempts: jobMaxAttempts, UniqueOpts: river.UniqueOpts{ByArgs: true, ByState: liveStates}}
}

type dramaCanvasImportWorker struct {
	river.WorkerDefaults[DramaCanvasImportArgs]
	rt *Runtime
}

func (worker *dramaCanvasImportWorker) Work(ctx context.Context, job *river.Job[DramaCanvasImportArgs]) error {
	if !worker.rt.gate.tryAcquire() {
		return river.JobSnooze(time.Second)
	}
	defer worker.rt.gate.release()
	return worker.rt.cfg.DramaCanvasImport.HandleDramaCanvasImport(ctx, job.Args.JobID, job.Attempt >= job.MaxAttempts)
}

// EnqueueDramaCanvasImportTx 在短剧转画布收据的事务中入队。
func (rt *Runtime) EnqueueDramaCanvasImportTx(ctx context.Context, tx *sql.Tx, id uint64) error {
	if rt.cfg.DramaCanvasImport == nil {
		return errors.New("短剧转画布执行器未配置")
	}
	_, err := rt.client.InsertTx(ctx, tx, DramaCanvasImportArgs{JobID: id}, withRequestMeta(ctx, nil))
	return err
}
