package h3format

import (
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// TextFields 是文生写法必须出现的三个字段名。
var TextFields = []string{"integrated_multimodal_description:", "overall_soundscape:", "non_diegetic_music:"}

var (
	// anyLabel 是全参考写法的全部标签，文生写法里一个都不该有
	anyLabel   = regexp.MustCompile(`<(Subject|Picture|Video|Audio) \d+>`)
	subject    = regexp.MustCompile(`<Subject (\d+)>`)
	subjectDef = regexp.MustCompile(`(?m)^\s*<Subject (\d+)>`)
)

// CheckText 检查文生写法：三个字段齐全，不出现全参考写法的标签（人物和场景直接写外貌）。
func CheckText(out string) error {
	for _, field := range TextFields {
		if !strings.Contains(out, field) {
			return fmt.Errorf("缺少字段 %s", strings.TrimSuffix(field, ":"))
		}
	}
	if m := anyLabel.FindString(out); m != "" {
		return fmt.Errorf("文生写法不使用 %s 这类参考标签，人物和场景直接写外貌", m)
	}
	return nil
}

// CheckReference 检查全参考写法在官方指南里的结构要求：六段齐全有序；<Subject N> 都在 subject_definitions
// 的行首单独定义、从 1 起连续编号；summary 以任务类型开头（如 [reference generation]）。
// 参考来源怎么写（素材编号、资产引用）是各调用方自己的约定，不在这里检查。
func CheckReference(out string) error {
	if err := Check(out); err != nil {
		return err
	}
	defStart, defEnd := Span(out, "subject_definitions")
	defs := map[int]bool{}
	for _, m := range subjectDef.FindAllStringSubmatch(out[defStart:defEnd], -1) {
		n, _ := strconv.Atoi(m[1])
		defs[n] = true
	}
	for _, m := range subject.FindAllStringSubmatch(out, -1) {
		if n, _ := strconv.Atoi(m[1]); !defs[n] {
			return fmt.Errorf("%s 没有在 subject_definitions 里以单独一行定义", m[0])
		}
	}
	nums := make([]int, 0, len(defs))
	for n := range defs {
		nums = append(nums, n)
	}
	slices.Sort(nums)
	for i, n := range nums {
		if n != i+1 {
			return fmt.Errorf("<Subject N> 要从 1 起连续编号，缺了 <Subject %d>", i+1)
		}
	}
	if !strings.HasPrefix(Body(out, "summary"), "[reference generation") {
		return fmt.Errorf("summary 要以任务类型开头，例如 [reference generation] 或 [reference generation + audio reference]")
	}
	return nil
}
