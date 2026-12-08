CREATE TABLE "daily" (
	"user_id" text NOT NULL,
	"day" text NOT NULL,
	"progress" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"first_win" boolean DEFAULT false NOT NULL,
	"match_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "daily_user_id_day_pk" PRIMARY KEY("user_id","day")
);
--> statement-breakpoint
ALTER TABLE "daily" ADD CONSTRAINT "daily_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;