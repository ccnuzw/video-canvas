package canvasdoc

import "strings"

func rewriteFilingRefs(data map[string]any, resolve func(string) (string, bool)) {
	refs, ok := data["filedImageRefs"].([]any)
	if !ok {
		return
	}
	kept := make([]any, 0, len(refs))
	for _, value := range refs {
		ref, _ := value.(string)
		kind, key, found := strings.Cut(ref, ":")
		if !found || key == "" {
			continue
		}
		switch kind {
		case "source":
			kept = append(kept, ref)
		case "asset":
			if target, ok := resolve(key); ok {
				kept = append(kept, "asset:"+target)
			}
		}
	}
	data["filedImageRefs"] = kept
}
