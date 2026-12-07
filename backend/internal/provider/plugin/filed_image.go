package plugin

import (
	"context"
	"fmt"

	"video-canvas/internal/provider"
)

func requiredFiledImages(ids []uint64) map[uint64]bool {
	if len(ids) == 0 {
		return nil
	}
	required := make(map[uint64]bool, len(ids))
	for _, id := range ids {
		required[id] = false
	}
	return required
}

func (o *operation) resolveRequiredFiledImage(ctx context.Context, ref fileRef, id uint64) (string, error) {
	resolver, ok := o.e.opts.FiledAssets.(provider.StrictFiledAssetResolver)
	if !ok || !ref.filed || ref.as == "base64" {
		return "", o.filedImageUnavailable(id)
	}
	uri, state, err := resolver.StrictFiledAsset(ctx, o.task.UserID, id, o.rt.Channel)
	if err != nil || state != provider.FilingAssetActive || uri == "" {
		return "", o.filedImageUnavailable(id)
	}
	o.requiredFiled[id] = true
	return uri, nil
}

func (o *operation) checkRequiredFiledImages() error {
	for id, used := range o.requiredFiled {
		if !used {
			return o.filedImageUnavailable(id)
		}
	}
	return nil
}

func (o *operation) filedImageUnavailable(id uint64) error {
	return terminalErr(provider.CodeFiledImageUnavailable, fmt.Sprintf("图片 %d 在渠道 %s 无法使用备案引用", id, o.rt.Channel.Key), nil)
}
