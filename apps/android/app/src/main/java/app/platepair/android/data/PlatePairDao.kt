package app.platepair.android.data

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

@Dao
interface PlatePairDao {
    @Query("SELECT * FROM jobs ORDER BY updatedAt DESC")
    fun observeJobs(): Flow<List<JobEntity>>

    @Query("SELECT * FROM jobs WHERE id = :jobId")
    fun observeJob(jobId: String): Flow<JobEntity?>

    @Query("SELECT * FROM jobs WHERE id = :jobId")
    suspend fun job(jobId: String): JobEntity?

    @Insert
    suspend fun insertJob(job: JobEntity)

    @Query("UPDATE jobs SET revision = revision + 1, updatedAt = :now WHERE id = :jobId")
    suspend fun bumpRevision(jobId: String, now: Long)

    @Query("UPDATE jobs SET reviewedRevision = revision, updatedAt = :now WHERE id = :jobId")
    suspend fun markReviewed(jobId: String, now: Long)

    @Query("DELETE FROM jobs WHERE id = :jobId")
    suspend fun deleteJob(jobId: String)

    @Query("SELECT * FROM evidence WHERE jobId = :jobId ORDER BY createdAt")
    fun observeEvidence(jobId: String): Flow<List<EvidenceEntity>>

    @Query("SELECT * FROM evidence WHERE jobId = :jobId ORDER BY createdAt")
    suspend fun evidence(jobId: String): List<EvidenceEntity>

    @Query("SELECT * FROM evidence WHERE id = :evidenceId")
    suspend fun evidenceById(evidenceId: String): EvidenceEntity?

    @Insert
    suspend fun insertEvidence(evidence: EvidenceEntity)

    @Query("UPDATE evidence SET status = :status WHERE id = :evidenceId")
    suspend fun setEvidenceStatus(evidenceId: String, status: String)

    @Query("UPDATE evidence SET inferredKind = :kind, qualityFlags = :qualityFlags WHERE id = :evidenceId")
    suspend fun setEvidenceReading(evidenceId: String, kind: String?, qualityFlags: String)

    @Query("SELECT * FROM fields WHERE jobId = :jobId")
    fun observeFields(jobId: String): Flow<List<FieldEntity>>

    @Upsert
    suspend fun upsertField(field: FieldEntity)

    @Query("SELECT * FROM observations WHERE jobId = :jobId")
    fun observeObservations(jobId: String): Flow<List<ObservationEntity>>

    @Query("DELETE FROM observations WHERE evidenceId = :evidenceId")
    suspend fun deleteObservationsFor(evidenceId: String)

    @Insert
    suspend fun insertObservations(observations: List<ObservationEntity>)

    @Insert
    suspend fun insertRun(run: RunEntity)

    @Query("SELECT * FROM runs WHERE jobId = :jobId ORDER BY finishedAt DESC")
    fun observeRuns(jobId: String): Flow<List<RunEntity>>

    @Query("SELECT * FROM consents")
    fun observeConsents(): Flow<List<ConsentEntity>>

    @Query("SELECT contentHash FROM consents")
    suspend fun consentedHashes(): List<String>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertConsent(consent: ConsentEntity)

    @Query("SELECT * FROM resolutions WHERE jobId = :jobId")
    fun observeResolutions(jobId: String): Flow<List<ResolutionEntity>>

    @Upsert
    suspend fun upsertResolution(resolution: ResolutionEntity)
}
