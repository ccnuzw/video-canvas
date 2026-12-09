package model

import (
	"time"

	"gorm.io/datatypes"
)

// CanvasArchiveObjectPrefix 保留给受鉴权保护的 ZIP 文件。
const CanvasArchiveObjectPrefix = "canvas-archives/"

// CanvasArchiveJob 是选区下载任务的持久记录，队列重启后可以继续处理或恢复状态。
type CanvasArchiveJob struct {
	ID            uint64         `gorm:"primaryKey"`
	CanvasID      uint64         `gorm:"not null;uniqueIndex:idx_canvas_archive_request,priority:1;index:idx_canvas_archive_canvas,priority:1"`
	UserID        uint64         `gorm:"not null;uniqueIndex:idx_canvas_archive_request,priority:2;index:idx_canvas_archive_canvas,priority:2"`
	OwnerID       uint64         `gorm:"not null"`
	RequestKey    string         `gorm:"size:64;not null;uniqueIndex:idx_canvas_archive_request,priority:3"`
	RequestDigest string         `gorm:"size:64;not null"`
	Items         datatypes.JSON `gorm:"not null"`
	AllowedIDs    datatypes.JSON `gorm:"not null"`
	Included      datatypes.JSON `gorm:"not null"`
	Failed        datatypes.JSON `gorm:"not null"`
	State         string         `gorm:"size:16;not null"`
	Total         int            `gorm:"not null"`
	Processed     int            `gorm:"not null;default:0"`
	Message       string         `gorm:"not null;default:''"`
	ArchiveKey    string         `gorm:"size:512;not null;default:''"`
	StorageID     uint64         `gorm:"not null;default:0"`
	Attempt       int            `gorm:"not null;default:0"`
	ExpiresAt     time.Time      `gorm:"not null;index:idx_canvas_archive_jobs_expires_at"`
	CreatedAt     time.Time      `gorm:"not null"`
	UpdatedAt     time.Time      `gorm:"not null"`
}

// TableName 返回选区下载任务表名。
func (CanvasArchiveJob) TableName() string { return "canvas_archive_jobs" }
