package notify

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"fmt"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/smtp"
	"strconv"
	"strings"
	"time"
)

// Mailer: pengirim email. Implementasi nyata memakai SMTP; tes memakai tiruan.
type Mailer interface {
	Configured() bool
	Send(ctx context.Context, to, subject, text, htmlBody string) error
}

// SMTPConfig dari env SMTP_*.
type SMTPConfig struct {
	Host     string
	Port     int // 587 (STARTTLS) atau 465 (TLS langsung)
	Username string
	Password string
	From     string // mis. "Frosmart <noreply@domainanda>"
}

type SMTPMailer struct{ Cfg SMTPConfig }

func (m *SMTPMailer) Configured() bool { return m != nil && m.Cfg.Host != "" && m.Cfg.From != "" }

func isLocal(host string) bool {
	return host == "localhost" || host == "127.0.0.1" || host == "::1" || strings.HasSuffix(host, ".local")
}

func (m *SMTPMailer) Send(ctx context.Context, to, subject, text, htmlBody string) error {
	if !m.Configured() {
		return errors.New("SMTP belum diatur")
	}
	from, err := mail.ParseAddress(m.Cfg.From)
	if err != nil {
		return fmt.Errorf("SMTP_FROM tidak valid: %w", err)
	}
	rcpt, err := mail.ParseAddress(to)
	if err != nil {
		return fmt.Errorf("alamat email tujuan tidak valid: %w", err)
	}
	msg, err := buildMIME(from, rcpt, subject, text, htmlBody)
	if err != nil {
		return err
	}
	port := m.Cfg.Port
	if port == 0 {
		port = 587
	}
	addr := net.JoinHostPort(m.Cfg.Host, strconv.Itoa(port))
	dl, ok := ctx.Deadline()
	if !ok {
		dl = time.Now().Add(30 * time.Second)
	}
	d := net.Dialer{Deadline: dl}
	tlsCfg := &tls.Config{ServerName: m.Cfg.Host, MinVersion: tls.VersionTLS12}

	var conn net.Conn
	if port == 465 {
		conn, err = tls.DialWithDialer(&d, "tcp", addr, tlsCfg)
	} else {
		conn, err = d.DialContext(ctx, "tcp", addr)
	}
	if err != nil {
		return err
	}
	_ = conn.SetDeadline(dl)
	c, err := smtp.NewClient(conn, m.Cfg.Host)
	if err != nil {
		conn.Close()
		return err
	}
	defer c.Close()
	if port != 465 {
		if ok, _ := c.Extension("STARTTLS"); ok {
			if err := c.StartTLS(tlsCfg); err != nil {
				return err
			}
		} else if !isLocal(m.Cfg.Host) {
			return errors.New("server SMTP tidak mendukung STARTTLS")
		}
	}
	if m.Cfg.Username != "" {
		if err := c.Auth(smtp.PlainAuth("", m.Cfg.Username, m.Cfg.Password, m.Cfg.Host)); err != nil {
			return err
		}
	}
	if err := c.Mail(from.Address); err != nil {
		return err
	}
	if err := c.Rcpt(rcpt.Address); err != nil {
		return err
	}
	w, err := c.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write(msg); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	return c.Quit()
}

func randHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func qp(s string) string {
	var b bytes.Buffer
	w := quotedprintable.NewWriter(&b)
	_, _ = w.Write([]byte(s))
	_ = w.Close()
	return b.String()
}

// buildMIME: multipart/alternative (teks + HTML), UTF-8, quoted-printable.
func buildMIME(from, to *mail.Address, subject, text, htmlBody string) ([]byte, error) {
	if strings.ContainsAny(subject, "\r\n") {
		return nil, errors.New("subjek tidak boleh berisi baris baru")
	}
	boundary := "frosmart-" + randHex(12)
	domain := from.Address[strings.LastIndex(from.Address, "@")+1:]
	var b bytes.Buffer
	h := func(k, v string) { fmt.Fprintf(&b, "%s: %s\r\n", k, v) }
	h("From", from.String())
	h("To", to.String())
	h("Subject", mime.QEncoding.Encode("utf-8", subject))
	h("Date", time.Now().Format(time.RFC1123Z))
	h("Message-ID", "<"+randHex(16)+"@"+domain+">")
	h("MIME-Version", "1.0")
	h("Auto-Submitted", "auto-generated")
	h("Content-Type", `multipart/alternative; boundary="`+boundary+`"`)
	b.WriteString("\r\n")
	for _, part := range []struct{ ct, body string }{{"text/plain", text}, {"text/html", htmlBody}} {
		fmt.Fprintf(&b, "--%s\r\nContent-Type: %s; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n%s\r\n", boundary, part.ct, qp(part.body))
	}
	fmt.Fprintf(&b, "--%s--\r\n", boundary)
	return b.Bytes(), nil
}
