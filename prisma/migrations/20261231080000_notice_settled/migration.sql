-- What settled a notice nobody opened ("The post was approved."). Null = opened or marked read by the person, or still unread.
ALTER TABLE "Notification" ADD COLUMN "settled" TEXT;
