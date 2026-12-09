package service_test

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"io"
	"slices"
	"strings"
	"testing"

	"video-canvas/internal/model"
	"video-canvas/internal/provider"
	"video-canvas/internal/service"
)

func TestCanvasArchivePreservesOriginalsAndReportsFailures(t *testing.T) {
	items := []service.CanvasArchiveItem{
		{AssetID: "1", Label: "../雨夜"}, {AssetID: "2", Label: "../雨夜"},
		{AssetID: "3", Label: "空镜"}, {AssetID: "4", Label: "不可用"},
	}
	var output bytes.Buffer
	open := func(_ context.Context, assetID uint64) (*provider.AssetFile, error) {
		if assetID == 4 {
			return nil, errors.New("unavailable")
		}
		kind, mime := "image", "image/png"
		if assetID == 3 {
			kind, mime = "video", "video/mp4"
		}
		return &provider.AssetFile{
			Asset: &model.Asset{Kind: kind, MimeType: mime, ByteSize: 4},
			Body:  io.NopCloser(strings.NewReader("data")),
		}, nil
	}
	var failed []string
	err := service.WriteCanvasArchive(context.Background(), t.TempDir(), &output, items, open, func(item service.CanvasArchiveItem, reason string) error {
		if reason != "" {
			failed = append(failed, item.AssetID)
		}
		return nil
	})
	if err != nil || !slices.Equal(failed, []string{"4"}) {
		t.Fatalf("unexpected archive result err=%v failed=%v", err, failed)
	}
	archive, err := zip.NewReader(bytes.NewReader(output.Bytes()), int64(output.Len()))
	if err != nil {
		t.Fatal(err)
	}
	names := []string{"图片/雨夜.png", "图片/雨夜 (2).png", "视频/空镜.mp4"}
	if len(archive.File) != len(names) {
		t.Fatalf("unexpected file count %d", len(archive.File))
	}
	for index, entry := range archive.File {
		if entry.Name != names[index] {
			t.Fatalf("entry %d name = %q, want %q", index, entry.Name, names[index])
		}
		body, err := entry.Open()
		if err != nil {
			t.Fatal(err)
		}
		value, err := io.ReadAll(body)
		if err = errors.Join(err, body.Close()); err != nil || string(value) != "data" {
			t.Fatalf("invalid entry %q: value=%q err=%v", entry.Name, value, err)
		}
	}
}

func TestCanvasArchiveStopsWhenProgressPersistenceFails(t *testing.T) {
	var output bytes.Buffer
	progressErr := errors.New("progress unavailable")
	open := func(_ context.Context, _ uint64) (*provider.AssetFile, error) {
		return &provider.AssetFile{
			Asset: &model.Asset{Kind: "image", MimeType: "image/png", ByteSize: 4},
			Body:  io.NopCloser(strings.NewReader("data")),
		}, nil
	}

	err := service.WriteCanvasArchive(context.Background(), t.TempDir(), &output,
		[]service.CanvasArchiveItem{{AssetID: "1", Label: "image"}}, open,
		func(service.CanvasArchiveItem, string) error { return progressErr })
	if !errors.Is(err, progressErr) {
		t.Fatalf("error = %v, want %v", err, progressErr)
	}
}
