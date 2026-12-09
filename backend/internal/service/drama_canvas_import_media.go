package service

import (
	"context"
	"fmt"
	"maps"
	"slices"
	"strconv"

	"video-canvas/internal/agent/canvasgraph"
	"video-canvas/internal/model"
)

type dramaImportMedia struct {
	assets map[uint64]model.Asset
	url    func(string) string
	used   map[uint64]bool
	gaps   []string
}

// importMediaIDs gathers known media references from the selected graph before resolving their ownership.
func importMediaIDs(graph *canvasgraph.Graph) []uint64 {
	ids := map[uint64]bool{}
	for _, node := range graph.Nodes {
		visitImportMedia(node.Data(), func(value any, _ map[string]any, _ string) bool {
			if id := importAssetID(value); id != 0 {
				ids[id] = true
			}
			return true
		})
	}
	return slices.Sorted(maps.Keys(ids))
}

// apply validates included references and refreshes their addresses from the authoritative media rows.
func (media *dramaImportMedia) apply(ctx context.Context, result *canvasgraph.DramaImportResult) ([]uint64, error) {
	media.used = map[uint64]bool{}
	for _, node := range result.Graph.Nodes {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		data := node.Data()
		missing := 0
		visitImportMedia(data, func(value any, holder map[string]any, address string) bool {
			if media.applyOne(value, holder, address) {
				return true
			}
			missing++
			return false
		})
		media.cleanNode(node, missing)
	}
	result.Report.Gaps = append(result.Report.Gaps, media.gaps...)
	return slices.Sorted(maps.Keys(media.used)), nil
}

func (media *dramaImportMedia) applyOne(value any, holder map[string]any, address string) bool {
	id := importAssetID(value)
	asset, ok := media.assets[id]
	if ok {
		url := asset.PublicURL
		if url == "" && asset.StorageKey != "" {
			url = media.url(asset.StorageKey)
		}
		ok = url != ""
		if ok && holder != nil {
			holder[address] = url
			if _, exists := holder["durationMs"]; exists && asset.DurationMs > 0 {
				holder["durationMs"] = asset.DurationMs
			}
		}
	}
	if !ok && holder != nil {
		delete(holder, address)
		delete(holder, "assetId")
	}
	if ok {
		media.used[id] = true
	}
	return ok
}

func (media *dramaImportMedia) cleanNode(node canvasgraph.Node, missing int) {
	data := node.Data()
	if missing > 0 {
		media.gaps = append(media.gaps, fmt.Sprintf("%v · %d 处素材引用不可用", data["label"], missing))
	}
	for _, key := range []string{"outputs", "importedOutputs"} {
		outputs, _ := data[key].([]any)
		if len(outputs) > 0 {
			data[key] = slices.DeleteFunc(outputs, func(value any) bool { return importAssetID(importObject(value)["assetId"]) == 0 })
		}
	}
	if asset, ok := media.assets[importAssetID(data["assetId"])]; ok {
		if data["label"] == "剪辑素材" {
			data["kind"], data["mediaType"], data["fileName"] = asset.Kind, asset.Kind, asset.FileName
		}
		if asset.Width > 0 && asset.Height > 0 {
			data["mediaAspect"] = float64(asset.Width) / float64(asset.Height)
		}
	} else if missing > 0 && node.Kind() != canvasgraph.KindScript {
		if data["activeOutputId"] != nil {
			data["outputSelection"] = "none"
			delete(data, "activeOutputId")
		}
		if data["status"] == "done" {
			data["status"] = "idle"
		}
	}
}

func importAssetID(value any) uint64 {
	switch typed := value.(type) {
	case float64:
		if typed > 0 && typed < 1<<53 && typed == float64(uint64(typed)) {
			return uint64(typed)
		}
	case string:
		id, _ := strconv.ParseUint(typed, 10, 64)
		return id
	}
	return 0
}

func importObject(value any) map[string]any {
	object, _ := value.(map[string]any)
	return object
}

type importMediaVisitor func(any, map[string]any, string) bool

// visitImportMedia traverses the canvas fields whose media identity is understood by its editors.
func visitImportMedia(data map[string]any, visit importMediaVisitor) {
	visitImportHolder(data, "src", visit)
	for _, key := range []string{"outputs", "importedOutputs"} {
		outputs, _ := data[key].([]any)
		for _, value := range outputs {
			visitImportHolder(importObject(value), "src", visit)
		}
	}
	visitImportParams(data, visit)
	visitImportNested(data, visit)
}

func visitImportHolder(holder map[string]any, address string, visit importMediaVisitor) {
	if id, exists := holder["assetId"]; exists {
		visit(id, holder, address)
	}
}

func visitImportParams(data map[string]any, visit importMediaVisitor) {
	params := importObject(data["params"])
	for _, key := range []string{"images", "videos", "audios"} {
		values, ok := params[key].([]any)
		if !ok {
			continue
		}
		kept := make([]any, 0, len(values))
		for _, value := range values {
			if visit(value, nil, "") {
				kept = append(kept, value)
			}
		}
		params[key] = kept
	}
	paramAssets := importObject(data["paramAssets"])
	for _, id := range slices.Sorted(maps.Keys(paramAssets)) {
		if !visit(id, importObject(paramAssets[id]), "url") {
			delete(paramAssets, id)
		}
	}
}

func visitImportNested(data map[string]any, visit importMediaVisitor) {
	character := importObject(data["character"])
	extras, _ := character["extras"].([]any)
	for _, extra := range extras {
		visitImportHolder(importObject(extra), "src", visit)
	}
	voice := importObject(character["voice"])
	visitImportHolder(voice, "src", visit)
	visitImportHolder(importObject(importObject(data["scene"])["thumb"]), "url", visit)
	shots, _ := importObject(data["storyboard"])["shots"].([]any)
	for _, shot := range shots {
		visitImportHolder(importObject(importObject(shot)["image"]), "src", visit)
	}
	tracks, _ := importObject(data["timeline"])["tracks"].([]any)
	for _, track := range tracks {
		clips, _ := importObject(track)["clips"].([]any)
		for _, clip := range clips {
			visitImportHolder(importObject(importObject(clip)["host"]), "src", visit)
		}
	}
}
