// Package auth membungkus Supabase Auth (GoTrue) dan verifikasi JWT-nya.
// Browser tidak memanggil Supabase langsung; API Go yang memanggil lalu menyimpan token di cookie HttpOnly.
package auth

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

type Supabase struct {
	baseURL    string
	anonKey    string
	serviceKey string
	http       *http.Client
}

func NewSupabase(baseURL, anonKey, serviceKey string) *Supabase {
	return &Supabase{baseURL: baseURL, anonKey: anonKey, serviceKey: serviceKey, http: &http.Client{Timeout: 10 * time.Second}}
}

type Session struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	ExpiresIn    int    `json:"expires_in"`
	User         User   `json:"user"`
}

type User struct {
	ID    string `json:"id"`
	Email string `json:"email"`
	Phone string `json:"phone"`
}

// ErrInvalidCredentials: email/HP atau sandi salah (GoTrue 400 invalid_grant).
var ErrInvalidCredentials = errors.New("kredensial salah")

// ErrAlreadyRegistered: email/HP sudah terdaftar di Supabase Auth.
var ErrAlreadyRegistered = errors.New("sudah terdaftar")

type apiError struct {
	Status int
	Code   string `json:"error_code"`
	Err    string `json:"error"`
	Msg    string `json:"msg"`
}

func (e *apiError) Error() string {
	return fmt.Sprintf("supabase %d %s %s %s", e.Status, e.Code, e.Err, e.Msg)
}

func (s *Supabase) do(ctx context.Context, method, path, bearer, apikey string, in, out any) error {
	var body io.Reader
	if in != nil {
		b, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, s.baseURL+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("apikey", apikey)
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	res, err := s.http.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode >= 300 {
		e := &apiError{Status: res.StatusCode}
		_ = json.Unmarshal(raw, e)
		return e
	}
	if out != nil && len(raw) > 0 {
		return json.Unmarshal(raw, out)
	}
	return nil
}

// CreateUser membuat akun lewat Admin API (langsung terkonfirmasi; versi manual belum memakai OTP SMS/email).
func (s *Supabase) CreateUser(ctx context.Context, email, phone, password string, meta map[string]any) (User, error) {
	in := map[string]any{"password": password, "user_metadata": meta}
	if email != "" {
		in["email"], in["email_confirm"] = email, true
	}
	if phone != "" {
		in["phone"], in["phone_confirm"] = phone, true
	}
	var u User
	err := s.do(ctx, http.MethodPost, "/auth/v1/admin/users", s.serviceKey, s.serviceKey, in, &u)
	var ae *apiError
	if errors.As(err, &ae) && (ae.Status == 422 || ae.Code == "email_exists" || ae.Code == "phone_exists") {
		return u, ErrAlreadyRegistered
	}
	return u, err
}

// SignInPassword: identifier berisi email, atau nomor HP format 62xxxx.
func (s *Supabase) SignInPassword(ctx context.Context, email, phone, password string) (Session, error) {
	in := map[string]any{"password": password}
	if email != "" {
		in["email"] = email
	} else {
		in["phone"] = phone
	}
	var sess Session
	err := s.do(ctx, http.MethodPost, "/auth/v1/token?grant_type=password", "", s.anonKey, in, &sess)
	var ae *apiError
	if errors.As(err, &ae) && ae.Status == 400 {
		return sess, ErrInvalidCredentials
	}
	return sess, err
}

// Refresh memutar refresh token (Supabase merotasi token setiap dipakai).
func (s *Supabase) Refresh(ctx context.Context, refreshToken string) (Session, error) {
	var sess Session
	err := s.do(ctx, http.MethodPost, "/auth/v1/token?grant_type=refresh_token", "", s.anonKey,
		map[string]string{"refresh_token": refreshToken}, &sess)
	var ae *apiError
	if errors.As(err, &ae) && ae.Status < 500 {
		return sess, ErrInvalidCredentials
	}
	return sess, err
}

func (s *Supabase) SignOut(ctx context.Context, accessToken string) error {
	return s.do(ctx, http.MethodPost, "/auth/v1/logout?scope=local", accessToken, s.anonKey, nil, nil)
}

// RecoverEmail mengirim tautan reset sandi ke email (lewat SMTP Supabase).
func (s *Supabase) RecoverEmail(ctx context.Context, email, redirectTo string) error {
	return s.do(ctx, http.MethodPost, "/auth/v1/recover?redirect_to="+redirectTo, "", s.anonKey,
		map[string]string{"email": email}, nil)
}

func (s *Supabase) UpdatePassword(ctx context.Context, authUserID, password string) error {
	return s.do(ctx, http.MethodPut, "/auth/v1/admin/users/"+authUserID, s.serviceKey, s.serviceKey,
		map[string]string{"password": password}, nil)
}

// EnsureStorageBucket membuat bucket lewat Storage REST, karena S3 CreateBucket tidak bisa menandai bucket publik.
func (s *Supabase) EnsureStorageBucket(ctx context.Context, name string, public bool, maxBytes int64, mimes []string) error {
	in := map[string]any{"id": name, "name": name, "public": public, "file_size_limit": maxBytes, "allowed_mime_types": mimes}
	err := s.do(ctx, http.MethodPost, "/storage/v1/bucket", s.serviceKey, s.serviceKey, in, nil)
	var ae *apiError
	if errors.As(err, &ae) && (ae.Status == 409 || ae.Status == 400) {
		// Sudah ada: samakan pengaturannya.
		return s.do(ctx, http.MethodPut, "/storage/v1/bucket/"+name, s.serviceKey, s.serviceKey, in, nil)
	}
	return err
}

// UpdateUser mengubah email/HP akun di Supabase Auth (Admin API).
func (s *Supabase) UpdateUser(ctx context.Context, authUserID string, fields map[string]any) error {
	err := s.do(ctx, http.MethodPut, "/auth/v1/admin/users/"+authUserID, s.serviceKey, s.serviceKey, fields, nil)
	var ae *apiError
	if errors.As(err, &ae) && (ae.Status == 422 || ae.Code == "email_exists" || ae.Code == "phone_exists") {
		return ErrAlreadyRegistered
	}
	return err
}

// DeleteUser menghapus akun di Supabase Auth.
func (s *Supabase) DeleteUser(ctx context.Context, authUserID string) error {
	return s.do(ctx, http.MethodDelete, "/auth/v1/admin/users/"+authUserID, s.serviceKey, s.serviceKey, nil, nil)
}
