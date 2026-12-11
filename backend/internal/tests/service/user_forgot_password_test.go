package service_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"video-canvas/internal/cache"
	"video-canvas/internal/model"
	"video-canvas/internal/pkg/errcode"
	. "video-canvas/internal/service"
)

// newForgotSvc 打开 SMTP，并给找回密码单独一套验证码存储（与注册码互不覆盖）。
func newForgotSvc(repo *fakeUserRepo) (*UserService, *fakeMail) {
	mail := &fakeMail{enabled: true}
	svc, _, _, _ := newUserSvc(repo, func(d *UserDeps) {
		d.Mail = mail
		d.ResetCodes = cache.NewMemoryRegisterCodeStore(time.Now)
	})
	return svc, mail
}

func wantErrCode(t *testing.T, err error, code int) {
	t.Helper()
	var ec *errcode.Error
	if !errors.As(err, &ec) || ec.Code != code {
		t.Fatalf("期望错误码 %d，实际 %v", code, err)
	}
}

func TestUserService_SendForgotPasswordCode(t *testing.T) {
	ctx := context.Background()
	meta := ClientMeta{IP: "9.9.9.9", UserAgent: "ua"}

	t.Run("邮箱存在：发 6 位验证码到规范化后的邮箱", func(t *testing.T) {
		repo := newFakeUserRepo()
		repo.seed(model.User{Username: "alice", Email: "Alice@Example.com", Password: hashPw(t, "oldpw1")})
		svc, mail := newForgotSvc(repo)
		if err := svc.SendForgotPasswordCode(ctx, "  ALICE@example.com ", meta); err != nil {
			t.Fatal(err)
		}
		sent := mail.waitSent(t, 1)
		if len(sent) != 1 || sent[0].to != "alice@example.com" {
			t.Fatalf("收件人不对：%+v", sent)
		}
		if code := mail.lastCode(); len(code) != 6 {
			t.Fatalf("验证码不是 6 位：%q", code)
		}
	})

	t.Run("邮箱不存在：同样成功且不发信，避免枚举账号", func(t *testing.T) {
		repo := newFakeUserRepo()
		repo.seed(model.User{Username: "alice", Email: "a@x.com", Password: hashPw(t, "oldpw1")})
		svc, mail := newForgotSvc(repo)
		if err := svc.SendForgotPasswordCode(ctx, "nobody@x.com", meta); err != nil {
			t.Fatal(err)
		}
		// 发信是异步的，不能靠「等一会儿没动静」证明没发：再给真实账号发一封当哨兵，
		// 等它到了，发送记录里应该只有它
		if err := svc.SendForgotPasswordCode(ctx, "a@x.com", meta); err != nil {
			t.Fatal(err)
		}
		mail.waitSent(t, 1)
		time.Sleep(50 * time.Millisecond) // 给「误发」留一点冒头的时间
		sent := mail.waitSent(t, 1)
		if len(sent) != 1 || sent[0].to != "a@x.com" {
			t.Fatalf("不存在的邮箱不应发信：%+v", sent)
		}
	})

	t.Run("发信不阻塞接口：邮件服务卡住时也立刻返回成功", func(t *testing.T) {
		repo := newFakeUserRepo()
		repo.seed(model.User{Username: "alice", Email: "a@x.com", Password: hashPw(t, "oldpw1")})
		svc, mail := newForgotSvc(repo)
		mail.block = make(chan struct{})
		done := make(chan error, 1)
		go func() { done <- svc.SendForgotPasswordCode(ctx, "a@x.com", meta) }()
		select {
		case err := <-done:
			if err != nil {
				t.Fatal(err)
			}
		case <-time.After(2 * time.Second):
			t.Fatal("发信卡住时接口不应等它：SMTP 的耗时会暴露邮箱是否注册")
		}
		close(mail.block)
		mail.waitSent(t, 1)
	})

	t.Run("发信失败不外露：存在的邮箱也返回成功，不暴露 SMTP 错误", func(t *testing.T) {
		repo := newFakeUserRepo()
		repo.seed(model.User{Username: "alice", Email: "a@x.com", Password: hashPw(t, "oldpw1")})
		svc, mail := newForgotSvc(repo)
		mail.sendErr = errcode.ErrSMTPSendFailed.WithMsg("550 mailbox unavailable")
		if err := svc.SendForgotPasswordCode(ctx, "a@x.com", meta); err != nil {
			t.Fatalf("发信失败只记日志，接口应照常成功：%v", err)
		}
	})

	t.Run("SMTP 未启用：返回 53008", func(t *testing.T) {
		repo := newFakeUserRepo()
		repo.seed(model.User{Username: "alice", Email: "a@x.com"})
		svc, mail := newForgotSvc(repo)
		mail.enabled = false
		wantErrCode(t, svc.SendForgotPasswordCode(ctx, "a@x.com", meta), errcode.ErrSMTPNotConfigured.Code)
	})
}

func TestUserService_ResetPasswordByEmail(t *testing.T) {
	ctx := context.Background()
	meta := ClientMeta{IP: "9.9.9.9", UserAgent: "ua"}

	t.Run("正确验证码：改密码并把 token_version +1，验证码一次性", func(t *testing.T) {
		repo := newFakeUserRepo()
		u := repo.seed(model.User{Username: "alice", Email: "a@x.com", Password: hashPw(t, "oldpw1"), TokenVersion: 2})
		svc, mail := newForgotSvc(repo)
		if err := svc.SendForgotPasswordCode(ctx, "a@x.com", meta); err != nil {
			t.Fatal(err)
		}
		mail.waitSent(t, 1)
		code := mail.lastCode()
		if err := svc.ResetPasswordByEmail(ctx, " A@X.COM ", code, "newpw123", meta); err != nil {
			t.Fatal(err)
		}
		// 自助改密码是高风险动作，必须在登录记录里留痕（后台重置走的是 admin_audit）
		wroteReset := false
		for _, l := range repo.logs {
			if l.Kind == model.LoginKindReset && l.UserID == u.ID && l.Result == model.LoginResultOK {
				wroteReset = true
			}
		}
		if !wroteReset {
			t.Fatalf("重置密码应写一条 reset 记录：%+v", repo.logs)
		}
		if _, err := svc.Login(ctx, "alice", "newpw123", meta); err != nil {
			t.Fatalf("新密码应能登录：%v", err)
		}
		if _, err := svc.Login(ctx, "alice", "oldpw1", meta); err == nil {
			t.Fatal("旧密码应失效")
		}
		got, err := repo.GetByID(ctx, u.ID)
		if err != nil || got.TokenVersion != 3 {
			t.Fatalf("token_version 应 +1：%+v %v", got, err)
		}
		wantErrCode(t, svc.ResetPasswordByEmail(ctx, "a@x.com", code, "newpw456", meta), errcode.ErrCodeInvalid.Code)
	})

	t.Run("验证码错误与邮箱不存在：统一报验证码错误", func(t *testing.T) {
		for _, email := range []string{"a@x.com", "nobody@x.com"} {
			repo := newFakeUserRepo()
			repo.seed(model.User{Username: "alice", Email: "a@x.com", Password: hashPw(t, "oldpw1")})
			svc, _ := newForgotSvc(repo)
			if email == "a@x.com" {
				if err := svc.SendForgotPasswordCode(ctx, email, meta); err != nil {
					t.Fatal(err)
				}
			}
			wantErrCode(t, svc.ResetPasswordByEmail(ctx, email, "000000", "newpw123", meta), errcode.ErrCodeInvalid.Code)
		}
	})

	t.Run("新密码不合规：拒绝且不消费验证码", func(t *testing.T) {
		repo := newFakeUserRepo()
		repo.seed(model.User{Username: "alice", Email: "a@x.com", Password: hashPw(t, "oldpw1")})
		svc, mail := newForgotSvc(repo)
		if err := svc.SendForgotPasswordCode(ctx, "a@x.com", meta); err != nil {
			t.Fatal(err)
		}
		mail.waitSent(t, 1)
		code := mail.lastCode()
		wantErrCode(t, svc.ResetPasswordByEmail(ctx, "a@x.com", code, "123", meta), errcode.ErrInvalidParams.Code)
		if err := svc.ResetPasswordByEmail(ctx, "a@x.com", code, "newpw123", meta); err != nil {
			t.Fatalf("验证码不应被不合规的密码消费：%v", err)
		}
	})
}

func TestUserService_Register_RejectsEmailUsername(t *testing.T) {
	repo := newFakeUserRepo()
	svc, _, _, _ := newUserSvc(repo, nil)
	_, err := svc.Register(context.Background(), &model.RegisterUserReq{
		Username: "a@x.com",
		Email:    "a@x.com",
		Password: "strongpw1",
	}, ClientMeta{})
	wantErrCode(t, err, errcode.ErrInvalidParams.Code)
	if len(repo.users) != 0 {
		t.Fatal("邮箱格式的用户名不应建号")
	}
}
