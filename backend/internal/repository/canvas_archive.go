package repository

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"video-canvas/internal/model"
)

// CanvasArchiveEnqueuer 在下载收据事务中提交 River 任务。
type CanvasArchiveEnqueuer interface {
	EnqueueCanvasArchiveTx(context.Context, *sql.Tx, uint64) error
}

// CanvasArchiveRepository 持久化选区下载收据。
type CanvasArchiveRepository struct{ db *gorm.DB }

// NewCanvasArchiveRepository 组装选区下载仓储。
func NewCanvasArchiveRepository(db *gorm.DB) *CanvasArchiveRepository {
	return &CanvasArchiveRepository{db: db}
}

// Create 将任务收据和入队操作在同一事务提交。
func (r *CanvasArchiveRepository) Create(ctx context.Context, job *model.CanvasArchiveJob, enqueue CanvasArchiveEnqueuer) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(job).Error; err != nil {
			return err
		}
		conn, ok := tx.Statement.ConnPool.(*sql.Tx)
		if !ok || enqueue == nil {
			return errors.New("选区下载队列未配置")
		}
		return enqueue.EnqueueCanvasArchiveTx(ctx, conn, job.ID)
	})
}

// ByKey 在账号和画布范围内查找下载任务。
func (r *CanvasArchiveRepository) ByKey(ctx context.Context, user, canvas uint64, key string) (*model.CanvasArchiveJob, error) {
	var job model.CanvasArchiveJob
	err := r.db.WithContext(ctx).Where("user_id = ? AND canvas_id = ? AND request_key = ?", user, canvas, key).First(&job).Error
	return &job, translate(err)
}

// Latest 返回指定账号在当前归属下最近的有效任务。
func (r *CanvasArchiveRepository) Latest(ctx context.Context, user, canvas, owner uint64) (*model.CanvasArchiveJob, error) {
	var job model.CanvasArchiveJob
	err := r.db.WithContext(ctx).Where("user_id = ? AND canvas_id = ? AND owner_id = ? AND expires_at > now()", user, canvas, owner).
		Order("id DESC").Take(&job).Error
	return &job, translate(err)
}

// Claim 以 attempt 作为租约代次，旧 worker 不能覆盖新 worker 的结果。
func (r *CanvasArchiveRepository) Claim(ctx context.Context, id uint64, attempt int) (*model.CanvasArchiveJob, error) {
	var job model.CanvasArchiveJob
	claimed := false
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&job, id).Error; err != nil {
			return translate(err)
		}
		if !job.ExpiresAt.After(time.Now()) || (job.State != "queued" && job.State != "running") {
			return nil
		}
		if job.State == "running" && job.Attempt >= attempt {
			return nil
		}
		job.State = "running"
		job.Attempt = attempt
		job.Processed = 0
		claimed = true
		return tx.Model(&job).Updates(map[string]any{"state": job.State, "attempt": attempt, "processed": 0,
			"included": []byte("[]"), "failed": []byte("[]")}).Error
	})
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrNotFound
	}
	if err != nil || !claimed {
		return nil, err
	}
	return &job, nil
}

// Progress 更新当前尝试的打包进度。
func (r *CanvasArchiveRepository) Progress(ctx context.Context, job *model.CanvasArchiveJob, processed int, included, failed []byte) error {
	result := r.db.WithContext(ctx).Model(&model.CanvasArchiveJob{}).Where("id = ? AND attempt = ? AND state = 'running'", job.ID, job.Attempt).
		Updates(map[string]any{"processed": processed, "included": included, "failed": failed})
	if result.Error == nil && result.RowsAffected == 0 {
		return ErrRevisionConflict
	}
	return result.Error
}

// Finish 发布当前尝试的最终结果并刷新有效期。
func (r *CanvasArchiveRepository) Finish(ctx context.Context, job *model.CanvasArchiveJob, state, message, archiveKey string, storageID uint64, included, failed []byte, expiresAt time.Time) error {
	result := r.db.WithContext(ctx).Model(&model.CanvasArchiveJob{}).
		Where("id = ? AND attempt = ? AND state = 'running' AND expires_at > now()", job.ID, job.Attempt).
		Updates(map[string]any{"state": state, "message": message, "archive_key": archiveKey, "storage_id": storageID,
			"included": included, "failed": failed, "expires_at": expiresAt, "processed": job.Processed})
	if result.Error == nil && result.RowsAffected == 0 {
		return ErrRevisionConflict
	}
	return result.Error
}

// Expired 分批返回到期的任务。
func (r *CanvasArchiveRepository) Expired(ctx context.Context) ([]model.CanvasArchiveJob, error) {
	var jobs []model.CanvasArchiveJob
	err := r.db.WithContext(ctx).Where("expires_at <= now()").Order("expires_at, id").Limit(200).Find(&jobs).Error
	return jobs, err
}

// DeleteExpired 删除已经回收文件的过期任务记录。
func (r *CanvasArchiveRepository) DeleteExpired(ctx context.Context, id uint64) error {
	return r.db.WithContext(ctx).Where("id = ? AND expires_at <= now()", id).Delete(&model.CanvasArchiveJob{}).Error
}
