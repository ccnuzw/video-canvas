CREATE TABLE drama_canvas_imports (
    id bigserial PRIMARY KEY,
    user_id bigint NOT NULL,
    drama_id bigint NOT NULL,
    request_key varchar(64) NOT NULL,
    request_digest varchar(64) NOT NULL,
    title varchar(255) NOT NULL,
    status varchar(16) NOT NULL,
    canvas_id bigint,
    report jsonb NOT NULL,
    snapshot jsonb,
    asset_ids jsonb,
    error_code bigint NOT NULL DEFAULT 0,
    created_at timestamptz,
    updated_at timestamptz
);

CREATE UNIQUE INDEX uk_drama_canvas_import_key ON drama_canvas_imports (user_id, request_key);
CREATE INDEX idx_drama_canvas_import_source ON drama_canvas_imports (user_id, drama_id);
