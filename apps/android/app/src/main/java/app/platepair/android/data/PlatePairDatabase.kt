package app.platepair.android.data

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(
    entities = [
        JobEntity::class,
        EvidenceEntity::class,
        FieldEntity::class,
        RunEntity::class,
        ObservationEntity::class,
        ConsentEntity::class,
        ResolutionEntity::class,
    ],
    version = 1,
    exportSchema = false,
)
abstract class PlatePairDatabase : RoomDatabase() {
    abstract fun dao(): PlatePairDao

    companion object {
        fun create(context: Context): PlatePairDatabase =
            Room.databaseBuilder(context, PlatePairDatabase::class.java, "platepair.db").build()
    }
}
