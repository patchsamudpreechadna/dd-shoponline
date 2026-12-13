CREATE TABLE "storefront" (
	"id" integer PRIMARY KEY,
	"revision" integer NOT NULL,
	"catalog" jsonb NOT NULL
);
