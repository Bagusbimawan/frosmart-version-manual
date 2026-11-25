// Package service berisi use case. Handler HTTP hanya memvalidasi input dan memanggil service.
package service

import (
	"context"
	"encoding/json"
	"net/netip"

	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
)

// ActivityEntry: satu baris admin_activity_log. Before/After berupa struct apa pun (di-JSON-kan).
type ActivityEntry struct {
	AdminID  uuid.UUID
	Action   string // mis. payment.accept, shipment.update, bank_account.create
	Entity   string
	EntityID string
	Before   any
	After    any
	IP       *netip.Addr
}

// RecordActivity menulis log aktivitas admin. Panggil dengan Queries yang sama (WithTx)
// dengan perubahan datanya, supaya log dan perubahan selalu atomik.
func RecordActivity(ctx context.Context, q *store.Queries, e ActivityEntry) error {
	id := e.AdminID
	var entityID *string
	if e.EntityID != "" {
		entityID = &e.EntityID
	}
	return q.LogAdminActivity(ctx, store.LogAdminActivityParams{
		AdminID:  &id,
		Action:   e.Action,
		Entity:   e.Entity,
		EntityID: entityID,
		Before:   toJSON(e.Before),
		After:    toJSON(e.After),
		Ip:       e.IP,
	})
}

func toJSON(v any) json.RawMessage {
	if v == nil {
		return nil
	}
	b, err := json.Marshal(v)
	if err != nil {
		return nil
	}
	return b
}
