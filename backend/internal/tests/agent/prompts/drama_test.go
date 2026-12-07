package prompts_test

import (
	"fmt"
	"strings"
	"testing"

	"video-canvas/internal/agent/prompts"
)

func TestSystem_DramaAppendsRulesOnlyForDrama(t *testing.T) {
	base := strings.TrimRight(prompts.System("all"), "\n")
	if !strings.HasPrefix(base, fmt.Sprintf("<!-- 画布 Agent 系统提示词 版本 %d -->", prompts.Version)) {
		t.Errorf("提示词头部版本应与代码版本 %d 一致", prompts.Version)
	}
	drama := prompts.System("drama")
	if !strings.HasPrefix(drama, base+"\n\n") {
		t.Fatal("短剧必须追加原提示词")
	}
	for _, word := range []string{"当前模式：短剧助手", "drama_read", "drama_update_outline", "drama_update_episode", "drama_update_segment", "drama_run_job", "revision", "67005", "67004", "审批", "不等待", "撤销本轮", "角色卡由资产拆解"} {
		if !strings.Contains(drama, word) {
			t.Errorf("缺少 %s", word)
		}
		if word == "当前模式：短剧助手" || strings.HasPrefix(word, "drama_") {
			for _, mode := range []string{"all", "script", "storyboard", "prompt"} {
				if strings.Contains(prompts.System(mode), word) {
					t.Errorf("%s 模式被加入 %s", mode, word)
				}
			}
		}
	}
}

func TestSystem_TeachesImageFilingBadge(t *testing.T) {
	base := prompts.System("all")
	for _, word := range []string{"图片节点名称旁", "无需选中", "至少一个渠道通过", "视频参考图区域确认当前模型渠道"} {
		if !strings.Contains(base, word) {
			t.Errorf("图片节点备案说明缺少 %q", word)
		}
	}
}

func TestSystem_TeachesCLIFiling(t *testing.T) {
	for _, word := range []string{"vc asset filing preview", "vc asset filing submit", "vc asset filing list", "--model", "--request-key"} {
		if !strings.Contains(prompts.System("all"), word) {
			t.Errorf("CLI 备案说明缺少 %q", word)
		}
	}
}

func TestSystem_TeachesRoleFilingEntry(t *testing.T) {
	for _, word := range []string{
		"资产管理 → 角色", "资产拆解", "批量备案", "当前形象", "「全选」", "账户备案记录",
		"本剧备案进度", "「显示方式」", "「列表」或「平铺」", "片场可直接提交生成",
		"弹窗顶部", "「选图备案」", "切换列表和平铺保留勾选", "底部显示已选张数",
	} {
		if !strings.Contains(prompts.System("drama"), word) {
			t.Errorf("短剧角色备案说明缺少 %q", word)
		}
	}
}

func TestSystem_TeachesCharacterCards(t *testing.T) {
	base := prompts.System("all")
	for _, word := range []string{"人物用角色卡", "kind 为 character", "data.character", "先看画布上有没有这个角色的卡", "每个角色一张角色卡", "绑定人物音色", "参考音频", "voicePrompt"} {
		if !strings.Contains(base, word) {
			t.Errorf("提示词应讲清角色卡的用法，缺少 %q", word)
		}
	}
	if strings.Contains(base, "每个角色一个图片节点") {
		t.Error("人物不再用普通图片节点代替角色卡")
	}
}
