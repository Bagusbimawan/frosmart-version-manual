FROM golang:1.25-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -tags timetzdata -ldflags="-s -w" -o /out/frosmart ./cmd/frosmart

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/frosmart /frosmart
ENV TZ=Asia/Jakarta
EXPOSE 8080
ENTRYPOINT ["/frosmart"]
CMD ["serve"]
