include ../../.env
export

.PHONY: run worker migrate seed sqlc test
run:      ; go run ./cmd/frosmart serve
worker:   ; go run ./cmd/frosmart worker
migrate:  ; go run ./cmd/frosmart migrate
seed:     ; go run ./cmd/frosmart seed -assets ../../assets/img/landing
sqlc:     ; go run github.com/sqlc-dev/sqlc/cmd/sqlc@v1.30.0 generate
test:     ; go test ./...
