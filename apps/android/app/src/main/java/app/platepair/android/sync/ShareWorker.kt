package app.platepair.android.sync

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import app.platepair.android.PlatePairApplication
import app.platepair.android.data.OP_CONFLICT
import app.platepair.android.data.OP_DENIED
import app.platepair.android.data.OP_RETRY
import app.platepair.android.data.OutboxEntity
import app.platepair.android.data.SYNC_CONFLICT
import app.platepair.android.data.SYNC_FAILED
import app.platepair.android.data.SYNC_PENDING
import app.platepair.android.data.SyncRepository
import java.util.concurrent.TimeUnit

private const val MAX_ATTEMPTS = 6
private const val UNIQUE_WORK = "platepair-share-outbox"

/** Drains the share outbox for the signed-in account. Runs only with a network connection. */
class ShareWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val container = (applicationContext as PlatePairApplication).container
        val sync = container.workspaceSync ?: return Result.success()
        val uid = container.registeredUid() ?: return Result.success()
        val repository = container.syncRepository
        var retry = false
        for (op in repository.sendableOps(uid)) {
            if (sendOne(repository, sync, uid, op) == Outcome.RETRY) retry = true
        }
        return if (retry) Result.retry() else Result.success()
    }

    private enum class Outcome { DONE, RETRY }

    private suspend fun sendOne(repository: SyncRepository, sync: WorkspaceSync, uid: String, op: OutboxEntity): Outcome {
        val projection = repository.decodePayload(op)
        val job = repository.job(op.jobId)
        if (job == null || job.revision != projection.revision) {
            repository.dropStale(op, jobExists = job != null)
            return Outcome.DONE
        }
        val attempts = repository.markSending(op)
        return try {
            sync.sendShare(op.workspaceId, op.jobId, uid, projection)
            repository.markAcked(op, attempts)
            Outcome.DONE
        } catch (e: SyncError) {
            when (e.code) {
                SyncError.Code.OFFLINE -> if (attempts < MAX_ATTEMPTS) {
                    repository.markOp(op, attempts, OP_RETRY, SYNC_PENDING, e.message.orEmpty())
                    Outcome.RETRY
                } else {
                    repository.markOp(op, attempts, OP_DENIED, SYNC_FAILED, e.message.orEmpty())
                    Outcome.DONE
                }
                SyncError.Code.DENIED -> {
                    if (sync.serverHasProjection(op.workspaceId, op.jobId, uid, projection)) {
                        repository.markAcked(op, attempts)
                    } else {
                        repository.markOp(op, attempts, OP_CONFLICT, SYNC_CONFLICT, SyncRepository.CONFLICT_MESSAGE)
                    }
                    Outcome.DONE
                }
                else -> {
                    repository.markOp(op, attempts, OP_DENIED, SYNC_FAILED, e.message.orEmpty())
                    Outcome.DONE
                }
            }
        }
    }

    companion object {
        fun enqueue(context: Context) {
            val request = OneTimeWorkRequestBuilder<ShareWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(UNIQUE_WORK, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
        }
    }
}

