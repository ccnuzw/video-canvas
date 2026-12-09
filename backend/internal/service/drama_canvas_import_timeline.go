package service

import (
	"context"
	"fmt"
	"strconv"

	"video-canvas/internal/agent/canvasgraph"
	"video-canvas/internal/drama"
	"video-canvas/internal/model"
	"video-canvas/internal/pkg/idcodec"
	"video-canvas/internal/repository"
)

// addTimeline carries forward the saved edit and includes material that was imported into the editor but not placed on a track.
func (source *dramaImportSource) addTimeline(ctx context.Context, tx repository.DramaTx, episode model.DramaEpisode, segments []dramaImportSegment) error {
	timeline, err := readSavedImportTimeline(ctx, tx, source.project.UserID, episode.ID)
	if err != nil || timeline == nil {
		return err
	}
	byID := map[uint64]dramaImportSegment{}
	for _, segment := range segments {
		byID[segment.row.ID] = segment
	}
	tracks := make([]any, 0, len(timeline.tracks))
	for _, track := range timeline.tracks {
		tracks = append(tracks, importTrack(track, byID))
		for _, clip := range track.Clips {
			source.addTimelineLink(episode, clip, byID[clip.SegmentID])
		}
	}
	for _, id := range timeline.imports {
		if id != 0 {
			source.addTimelineMaterial(episode.No, id)
		}
	}
	node := newImportNode("import_timeline_"+idcodec.Encode(episode.ID), canvasgraph.KindCut, "剪辑时间线", episode.No, "timeline")
	node.Data()["timeline"] = map[string]any{"tracks": tracks}
	source.graph.Nodes = append(source.graph.Nodes, node)
	return nil
}

func (source *dramaImportSource) addTimelineLink(episode model.DramaEpisode, clip drama.TimelineClip, segment dramaImportSegment) {
	if clip.Kind != drama.ClipSegment {
		return
	}
	if importSegmentClip(clip, segment)["missingVersion"] == true {
		source.gaps = append(source.gaps, fmt.Sprintf("第 %d 集 · %s 轨道片段 %s 的视频版本不可用", episode.No, episode.Title, clip.ID))
	}
	if !clip.Pinned && segment.row.ID != 0 {
		source.addEdge("video_"+idcodec.Encode(clip.SegmentID), "import_timeline_"+idcodec.Encode(episode.ID))
	}
}

// addTimelineMaterial adds an independent material node for an item in the source editing bin.
func (source *dramaImportSource) addTimelineMaterial(episode int, asset uint64) {
	id := fmt.Sprintf("import_material_%d_%d", episode, asset)
	if source.graph.Node(id) == nil {
		node := newImportNode(id, canvasgraph.KindVideo, "剪辑素材", episode, "timelineAsset")
		node.Data()["assetId"] = strconv.FormatUint(asset, 10)
		node.Data()["uploaded"] = true
		node.Data()["status"] = "done"
		source.graph.Nodes = append(source.graph.Nodes, node)
	}
}

func importTrack(track drama.Track, segments map[uint64]dramaImportSegment) map[string]any {
	clips := make([]any, 0, len(track.Clips))
	start := int64(0)
	for _, input := range track.Clips {
		if track.Kind == drama.TrackMain {
			input.StartMS = start
			start += input.OutMS - input.InMS
		}
		clips = append(clips, importTimelineClip(input, segments[input.SegmentID], track.Kind))
	}
	var role any
	if track.Kind == drama.TrackAudio {
		role = track.Role
		if role == "" {
			role = model.TimelineRoleSfx
		}
	}
	return map[string]any{"id": track.ID, "kind": track.Kind, "role": role, "name": track.Name,
		"muted": track.Muted, "hidden": track.Hidden, "locked": track.Locked, "clips": clips}
}

func importTimelineClip(clip drama.TimelineClip, segment dramaImportSegment, track string) map[string]any {
	value := map[string]any{"id": clip.ID, "type": clip.Media, "ref": nil, "startMs": clip.StartMS, "inMs": clip.InMS,
		"outMs": clip.OutMS, "muted": clip.Muted, "volume": clip.Volume, "fadeInMs": clip.FadeInMS,
		"fadeOutMs": clip.FadeOutMS, "overlay": nil, "text": nil, "host": nil}
	if track == drama.TrackOverlay {
		value["overlay"] = map[string]any{"x": clip.X, "y": clip.Y, "scale": clip.Scale, "opacity": clip.Opacity}
	}
	switch clip.Kind {
	case drama.ClipText:
		value["type"] = "text"
		value["text"] = map[string]any{"text": clip.Text, "style": clip.Style, "pos": clip.Pos, "size": clip.Size}
	case drama.ClipSegment:
		value["type"] = "video"
		value["host"] = importSegmentClip(clip, segment)
	case drama.ClipAsset:
		value["host"] = map[string]any{"assetId": strconv.FormatUint(clip.AssetID, 10), "durationMs": clip.OutMS}
	}
	return value
}

func importSegmentClip(clip drama.TimelineClip, segment dramaImportSegment) map[string]any {
	host := map[string]any{"label": fmt.Sprintf("片段 %02d", segment.row.Seq+1), "durationMs": max(clip.OutMS, int64(segment.row.Seconds)*1000)}
	if segment.row.ID == 0 {
		host["missingVersion"] = true
		return host
	}
	if !clip.Pinned {
		host["followNodeId"] = "video_" + idcodec.Encode(segment.row.ID)
	}
	taskID := clip.TaskID
	if !clip.Pinned {
		taskID = 0
		if segment.row.ChosenTaskID != nil {
			taskID = *segment.row.ChosenTaskID
		}
	}
	if assetID := segment.assetFor[taskID]; assetID != 0 {
		host["assetId"] = strconv.FormatUint(assetID, 10)
	} else if taskID != 0 || clip.Pinned {
		host["missingVersion"] = true
	} else if !clip.Pinned {
		host["placeholder"] = true
	}
	return host
}
