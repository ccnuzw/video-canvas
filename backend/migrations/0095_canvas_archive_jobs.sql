CREATE TABLE canvas_archive_jobs (
    id bigserial PRIMARY KEY,
    canvas_id bigint NOT NULL,
    user_id bigint NOT NULL,
    owner_id bigint NOT NULL,
    request_key varchar(64) NOT NULL,
    request_digest varchar(64) NOT NULL,
    items jsonb NOT NULL,
    allowed_ids jsonb NOT NULL,
    included jsonb NOT NULL,
    failed jsonb NOT NULL,
    state varchar(16) NOT NULL,
    total bigint NOT NULL,
    processed bigint NOT NULL DEFAULT 0,
    message text NOT NULL DEFAULT '',
    archive_key varchar(512) NOT NULL DEFAULT '',
    storage_id bigint NOT NULL DEFAULT 0,
    attempt bigint NOT NULL DEFAULT 0,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
);

CREATE UNIQUE INDEX idx_canvas_archive_request ON canvas_archive_jobs (canvas_id, user_id, request_key);
CREATE INDEX idx_canvas_archive_canvas ON canvas_archive_jobs (canvas_id, user_id);
CREATE INDEX idx_canvas_archive_jobs_expires_at ON canvas_archive_jobs (expires_at);
