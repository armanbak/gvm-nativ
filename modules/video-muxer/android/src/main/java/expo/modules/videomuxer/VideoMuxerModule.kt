package expo.modules.videomuxer

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.nio.ByteBuffer

class VideoMuxerRequest : Record {
  @Field
  var videoUri: String? = null

  @Field
  var audioUri: String? = null

  @Field
  var outputUri: String? = null

  @Field
  var container: String? = null
}

/**
 * Merges a video-only and an audio-only download into one playable file.
 *
 * YouTube publishes resolutions above 360p as separate DASH tracks, so saving
 * a 1080p stream means muxing the picture and sound back together. Android's
 * MediaExtractor/MediaMuxer do that losslessly: samples are copied, never
 * re-encoded, which keeps the merge quick and the quality intact.
 */
class VideoMuxerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VideoMuxer")

    AsyncFunction("muxAsync") { request: VideoMuxerRequest ->
      mux(request)
    }
  }

  private fun mux(request: VideoMuxerRequest): Bundle {
    val videoPath = localPath(request.videoUri)
    val audioPath = localPath(request.audioUri)
    val outputPath = localPath(request.outputUri)
    val container = request.container?.lowercase() ?: "mp4"
    val outputFormat = when (container) {
      "webm" -> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
          throw IllegalArgumentException(
            "WebM merging needs Android 10 or newer. Pick an MP4 quality instead.",
          )
        }
        MediaMuxer.OutputFormat.MUXER_OUTPUT_WEBM
      }
      "mp4" -> MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4
      else -> throw IllegalArgumentException("Unsupported video container: $container")
    }

    for ((label, path) in listOf("video" to videoPath, "audio" to audioPath)) {
      if (!File(path).isFile) throw IllegalArgumentException("The $label download is missing.")
    }

    val output = File(outputPath)
    output.parentFile?.mkdirs()
    if (output.exists() && !output.delete()) {
      throw IllegalStateException("The merged video could not replace the old file.")
    }

    var videoExtractor: MediaExtractor? = null
    var audioExtractor: MediaExtractor? = null
    var muxer: MediaMuxer? = null
    var started = false

    try {
      videoExtractor = MediaExtractor().apply { setDataSource(videoPath) }
      audioExtractor = MediaExtractor().apply { setDataSource(audioPath) }

      val videoTrack = findTrack(videoExtractor, "video/")
      val audioTrack = findTrack(audioExtractor, "audio/")
      if (videoTrack < 0) throw IllegalArgumentException("The download has no video track.")
      if (audioTrack < 0) throw IllegalArgumentException("The download has no audio track.")

      val videoFormat = videoExtractor.getTrackFormat(videoTrack)
      val audioFormat = audioExtractor.getTrackFormat(audioTrack)
      validateTracks(videoFormat, audioFormat, container)

      videoExtractor.selectTrack(videoTrack)
      audioExtractor.selectTrack(audioTrack)

      val video = SampleReader(videoExtractor, videoFormat, 16 * 1024 * 1024)
      val audio = SampleReader(audioExtractor, audioFormat, 2 * 1024 * 1024)
      video.readNext()
      audio.readNext()
      if (!video.hasSample || !audio.hasSample) {
        throw IllegalArgumentException("One of the downloaded streams is empty.")
      }

      // YouTube tracks usually start at zero, but normalise the shared start
      // so MediaMuxer never receives a negative timestamp.
      val originUs = minOf(video.info.presentationTimeUs, audio.info.presentationTimeUs)

      muxer = MediaMuxer(outputPath, outputFormat)
      if (outputFormat == MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4) {
        rotationOf(videoFormat)?.let { muxer.setOrientationHint(it) }
      }
      val videoOutputTrack = muxer.addTrack(videoFormat)
      val audioOutputTrack = muxer.addTrack(audioFormat)
      muxer.start()
      started = true

      while (video.hasSample || audio.hasSample) {
        val useVideo = !audio.hasSample ||
          (video.hasSample && video.info.presentationTimeUs <= audio.info.presentationTimeUs)
        val reader = if (useVideo) video else audio
        val sample = reader.info
        sample.presentationTimeUs = maxOf(0L, sample.presentationTimeUs - originUs)
        muxer.writeSampleData(
          if (useVideo) videoOutputTrack else audioOutputTrack,
          reader.buffer,
          sample,
        )
        reader.advance()
        reader.readNext()
      }

      muxer.stop()
      started = false

      val durationUs = maxOf(
        videoFormat.longOrZero(MediaFormat.KEY_DURATION),
        audioFormat.longOrZero(MediaFormat.KEY_DURATION),
      )
      return Bundle().apply {
        putString("outputUri", Uri.fromFile(output).toString())
        putLong("fileSize", output.length())
        putLong("durationMs", durationUs / 1_000L)
        putString("container", container)
      }
    } catch (error: Throwable) {
      if (output.exists()) output.delete()
      throw error
    } finally {
      if (started) {
        try {
          muxer?.stop()
        } catch (_: Throwable) {
          // The muxer had already failed; the output file is deleted above.
        }
      }
      try {
        muxer?.release()
      } catch (_: Throwable) {
        // Best-effort native cleanup.
      }
      videoExtractor?.release()
      audioExtractor?.release()
    }
  }

  private fun validateTracks(
    video: MediaFormat,
    audio: MediaFormat,
    container: String,
  ) {
    val videoMime = video.getString(MediaFormat.KEY_MIME) ?: ""
    val audioMime = audio.getString(MediaFormat.KEY_MIME) ?: ""
    if (container == "webm") {
      if (!videoMime.contains("vp9")) {
        throw IllegalArgumentException("This WebM download does not contain a VP9 video track.")
      }
      if (!audioMime.contains("opus")) {
        throw IllegalArgumentException("This WebM download does not contain an Opus audio track.")
      }
    } else {
      if (!videoMime.contains("avc")) {
        throw IllegalArgumentException("This download does not contain an H.264 video track.")
      }
      if (!audioMime.contains("mp4a")) {
        throw IllegalArgumentException("This download does not contain an AAC audio track.")
      }
    }
  }

  private fun findTrack(extractor: MediaExtractor, mimePrefix: String): Int {
    for (index in 0 until extractor.trackCount) {
      val mime = extractor.getTrackFormat(index).getString(MediaFormat.KEY_MIME) ?: continue
      if (mime.startsWith(mimePrefix)) return index
    }
    return -1
  }

  private fun rotationOf(format: MediaFormat): Int? {
    if (!format.containsKey(MediaFormat.KEY_ROTATION)) return null
    val rotation = format.getInteger(MediaFormat.KEY_ROTATION)
    return if (rotation == 0) null else rotation
  }

  private fun localPath(uri: String?): String {
    if (uri.isNullOrBlank()) throw IllegalArgumentException("A file URI is missing.")
    val parsed = Uri.parse(uri)
    val path = when {
      parsed.scheme == null || parsed.scheme == "file" -> parsed.path ?: uri
      else -> throw IllegalArgumentException("Only local file downloads can be merged.")
    }
    return path
  }

  private fun MediaFormat.longOrZero(key: String): Long =
    if (containsKey(key)) getLong(key) else 0L

  private class SampleReader(
    private val extractor: MediaExtractor,
    val format: MediaFormat,
    capacity: Int,
  ) {
    val buffer: ByteBuffer = ByteBuffer.allocate(capacity)
    val info = MediaCodec.BufferInfo()
    var hasSample = false

    fun readNext(): Boolean {
      buffer.clear()
      val size = try {
        extractor.readSampleData(buffer, 0)
      } catch (error: IllegalArgumentException) {
        throw IllegalArgumentException(
          "A video sample is too large to merge on this phone.",
          error,
        )
      }
      if (size < 0) {
        hasSample = false
        return false
      }
      info.set(0, size, extractor.sampleTime, extractor.sampleFlags)
      hasSample = true
      return true
    }

    fun advance() {
      extractor.advance()
    }
  }
}
