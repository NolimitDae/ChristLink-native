-- Event polls: a host asks attendees a question with 2-6 choices; one vote per person, changeable until closed
CREATE TABLE "public"."event_polls" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "question" TEXT NOT NULL,
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "event_polls_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "event_polls_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "idx_event_polls_event" ON "public"."event_polls"("event_id");

CREATE TABLE "public"."event_poll_options" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "poll_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "event_poll_options_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "event_poll_options_poll_id_fkey" FOREIGN KEY ("poll_id") REFERENCES "public"."event_polls"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "idx_event_poll_options_poll" ON "public"."event_poll_options"("poll_id");

CREATE TABLE "public"."event_poll_votes" (
    "poll_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "option_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "event_poll_votes_pkey" PRIMARY KEY ("poll_id", "user_id"),
    CONSTRAINT "event_poll_votes_poll_id_fkey" FOREIGN KEY ("poll_id") REFERENCES "public"."event_polls"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "event_poll_votes_option_id_fkey" FOREIGN KEY ("option_id") REFERENCES "public"."event_poll_options"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "event_poll_votes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
