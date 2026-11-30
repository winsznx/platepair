package app.platepair.android.data

import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

/**
 * v1 to v2: workspace sharing. Statements are copied from the exported schema in app/schemas
 * (MigrationSqlTest checks they stay in sync).
 */
internal val MIGRATION_1_2_STATEMENTS = listOf(
    "ALTER TABLE `jobs` ADD COLUMN `syncState` TEXT NOT NULL DEFAULT 'none'",
    "ALTER TABLE `jobs` ADD COLUMN `sharedRevision` INTEGER",
    "ALTER TABLE `jobs` ADD COLUMN `sharedWorkspaceId` TEXT",
    "ALTER TABLE `fields` ADD COLUMN `confirmationSource` TEXT",
    "CREATE TABLE IF NOT EXISTS `workspaces` (`accountUid` TEXT NOT NULL, `id` TEXT NOT NULL, `name` TEXT NOT NULL, `role` TEXT NOT NULL, `joinedAt` INTEGER NOT NULL, PRIMARY KEY(`accountUid`, `id`))",
    "CREATE TABLE IF NOT EXISTS `outbox` (`opId` TEXT NOT NULL, `accountUid` TEXT NOT NULL, `workspaceId` TEXT NOT NULL, `jobId` TEXT NOT NULL, `revision` INTEGER NOT NULL, `baseRevision` INTEGER NOT NULL, `payloadJson` TEXT NOT NULL, `payloadHash` TEXT NOT NULL, `status` TEXT NOT NULL, `attempts` INTEGER NOT NULL, `lastError` TEXT, `createdAt` INTEGER NOT NULL, PRIMARY KEY(`opId`), FOREIGN KEY(`jobId`) REFERENCES `jobs`(`id`) ON UPDATE NO ACTION ON DELETE CASCADE )",
    "CREATE INDEX IF NOT EXISTS `index_outbox_jobId` ON `outbox` (`jobId`)",
    "CREATE INDEX IF NOT EXISTS `index_outbox_status` ON `outbox` (`status`)",
    "CREATE TABLE IF NOT EXISTS `office_reviews` (`id` TEXT NOT NULL, `jobId` TEXT NOT NULL, `workspaceId` TEXT NOT NULL, `revision` INTEGER NOT NULL, `snapshotHash` TEXT NOT NULL, `decision` TEXT NOT NULL, `comments` TEXT NOT NULL, `requestedFieldKeys` TEXT NOT NULL, `reviewedBy` TEXT NOT NULL, `appliedAt` INTEGER NOT NULL, PRIMARY KEY(`id`), FOREIGN KEY(`jobId`) REFERENCES `jobs`(`id`) ON UPDATE NO ACTION ON DELETE CASCADE )",
    "CREATE INDEX IF NOT EXISTS `index_office_reviews_jobId` ON `office_reviews` (`jobId`)",
)

val MIGRATION_1_2 = object : Migration(1, 2) {
    override fun migrate(db: SupportSQLiteDatabase) {
        MIGRATION_1_2_STATEMENTS.forEach(db::execSQL)
    }
}
