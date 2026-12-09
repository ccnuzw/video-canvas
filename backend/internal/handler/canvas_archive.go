package handler

import (
	"net/http"
	"os"
	"time"

	"github.com/gin-gonic/gin"

	"video-canvas/internal/pkg/response"
	"video-canvas/internal/service"
)

// StartArchive 接收选区素材并启动后台打包。
func (h *CanvasShareHandler) StartArchive(c *gin.Context) {
	id, ok := CanvasPathID(c)
	if !ok {
		return
	}
	var req service.CanvasArchiveRequest
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 256<<10)
	if !BindJSON(c, &req) {
		return
	}
	status, err := h.service.StartArchive(c.Request.Context(), currentUserID(c), id, req)
	if err != nil {
		response.Fail(c, err)
		return
	}
	c.Header("Cache-Control", "private, no-store")
	response.OK(c, status)
}

// ArchiveStatus 返回该用户的打包进度。
func (h *CanvasShareHandler) ArchiveStatus(c *gin.Context) {
	id, ok := CanvasPathID(c)
	if !ok {
		return
	}
	status, err := h.service.ArchiveStatus(c.Request.Context(), currentUserID(c), id, c.Param("key"))
	if err != nil {
		response.Fail(c, err)
		return
	}
	c.Header("Cache-Control", "private, no-store")
	response.OK(c, status)
}

// LatestArchive 返回当前登录用户在此画布上最近的可恢复任务。
func (h *CanvasShareHandler) LatestArchive(c *gin.Context) {
	id, ok := CanvasPathID(c)
	if !ok {
		return
	}
	status, err := h.service.LatestArchive(c.Request.Context(), currentUserID(c), id)
	if err != nil {
		response.Fail(c, err)
		return
	}
	c.Header("Cache-Control", "private, no-store")
	response.OK(c, status)
}

// DownloadArchive 返回已经生成的 ZIP 文件。
func (h *CanvasShareHandler) DownloadArchive(c *gin.Context) {
	id, ok := CanvasPathID(c)
	if !ok {
		return
	}
	file, err := h.service.OpenArchive(c.Request.Context(), currentUserID(c), id, c.Param("key"))
	if err != nil {
		response.Fail(c, err)
		return
	}
	defer os.Remove(file.Name())
	defer file.Close()
	_ = http.NewResponseController(c.Writer).SetWriteDeadline(time.Now().Add(10 * time.Minute))
	c.Header("Cache-Control", "private, no-store")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("X-Accel-Buffering", "no")
	c.Header("Content-Type", "application/zip")
	c.Header("Content-Disposition", "attachment; filename=canvas-assets.zip")
	http.ServeContent(c.Writer, c.Request, "canvas-assets.zip", time.Time{}, file)
}
