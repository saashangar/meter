# The collector as a static binary on an empty image.
FROM golang:1.24-alpine AS build
WORKDIR /src
COPY go.mod ./
COPY *.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o /collector .
# a queue folder owned by the user the collector runs as
RUN mkdir -p /data && chown 65532:65532 /data

FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /collector /collector
COPY --from=build --chown=65532:65532 /data /data
USER 65532:65532
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=3s --retries=20 CMD ["/collector", "healthcheck"]
ENTRYPOINT ["/collector"]
