import React, { useCallback, useEffect, useRef, useState } from 'react';

const SLIDESHOW_VIDEOS = [
  '/assets/aistudio/video6_0f26d55b.mp4',
  '/assets/aistudio/video20_34774954.mp4',
  '/assets/aistudio/video18_573bf152.mp4',
  '/assets/aistudio/video1_85868c22.mp4',
  '/assets/aistudio/video5_81c34044.mp4',
  '/assets/aistudio/video4_270e7b6a.mp4',
  '/assets/aistudio/video8_bb223b71.mp4',
] as const;

const SLIDE_MAX_DURATION_MS = 11000;
const CROSSFADE_MS = 1000;

function enforceMutedInline(el: HTMLVideoElement) {
  el.defaultMuted = true;
  el.muted = true;
  el.playsInline = true;
  el.setAttribute('muted', '');
  el.setAttribute('playsinline', '');
  el.setAttribute('webkit-playsinline', '');
}

export const FuturisticBackground: React.FC = () => {
  const [activeSlot, setActiveSlot] = useState<0 | 1>(0);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [slotIndexes, setSlotIndexes] = useState<[number, number]>([0, 1]);
  const [activePlaying, setActivePlaying] = useState(false);
  const [slideshowDisabled, setSlideshowDisabled] = useState(false);

  const videoRefs = useRef<[HTMLVideoElement | null, HTMLVideoElement | null]>([
    null,
    null,
  ]);
  const preloadTimerRef = useRef<number | null>(null);
  const slideTimerRef = useRef<number | null>(null);
  const errorCountRef = useRef(0);
  const lastAdvanceAtRef = useRef(0);

  const playElement = useCallback((el: HTMLVideoElement | null, resetToStart = false) => {
    if (!el) return;
    enforceMutedInline(el);
    if (resetToStart) {
      try {
        if (el.currentTime > 0.25) {
          el.currentTime = 0;
        }
      } catch {
        // Ignore seek errors before metadata loads
      }
    }
    if (!el.paused && !resetToStart) return;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Retry once on user gesture or when media becomes ready
      });
    }
  }, []);

  const advanceToNext = useCallback(
    (fromSlot: 0 | 1, isError = false) => {
      if (slideshowDisabled) return;

      if (isError) {
        errorCountRef.current += 1;
        if (errorCountRef.current >= SLIDESHOW_VIDEOS.length) {
          setSlideshowDisabled(true);
          return;
        }
        // If standby slot errored while buffering, skip its queued video
        if (fromSlot !== activeSlot) {
          setSlotIndexes((prev) => {
            const next: [number, number] = [...prev] as [number, number];
            next[fromSlot] = (next[fromSlot] + 1) % SLIDESHOW_VIDEOS.length;
            return next;
          });
          return;
        }
      } else {
        if (fromSlot !== activeSlot) return;
        errorCountRef.current = 0;
      }

      const now = Date.now();
      if (!isError && now - lastAdvanceAtRef.current < 800) return;
      lastAdvanceAtRef.current = now;

      const nextSlot: 0 | 1 = fromSlot === 0 ? 1 : 0;
      const nextIndex = (currentIndex + 1) % SLIDESHOW_VIDEOS.length;
      const upcomingStandbyIndex = (nextIndex + 1) % SLIDESHOW_VIDEOS.length;

      setActivePlaying(false);
      setCurrentIndex(nextIndex);
      setActiveSlot(nextSlot);

      if (preloadTimerRef.current !== null) {
        window.clearTimeout(preloadTimerRef.current);
      }
      // After crossfade completes, load the upcoming slide into the finished slot
      preloadTimerRef.current = window.setTimeout(() => {
        setSlotIndexes((prev) => {
          const next: [number, number] = [...prev] as [number, number];
          next[fromSlot] = upcomingStandbyIndex;
          return next;
        });
      }, CROSSFADE_MS + 100);
    },
    [activeSlot, currentIndex, slideshowDisabled]
  );

  // Start playback whenever the active slot changes and schedule slideshow rotation
  useEffect(() => {
    if (slideshowDisabled) return;

    const activeEl = videoRefs.current[activeSlot];
    playElement(activeEl, true);

    if (slideTimerRef.current !== null) {
      window.clearTimeout(slideTimerRef.current);
    }
    slideTimerRef.current = window.setTimeout(() => {
      advanceToNext(activeSlot, false);
    }, SLIDE_MAX_DURATION_MS);

    return () => {
      if (slideTimerRef.current !== null) {
        window.clearTimeout(slideTimerRef.current);
      }
    };
  }, [activeSlot, currentIndex, slideshowDisabled, playElement, advanceToNext]);

  // Keep standby slot paused and buffered without interrupting the active slot
  const standbySlot: 0 | 1 = activeSlot === 0 ? 1 : 0;
  const standbyIndex = slotIndexes[standbySlot];
  useEffect(() => {
    if (slideshowDisabled) return;
    const standbyEl = videoRefs.current[standbySlot];
    if (!standbyEl) return;
    enforceMutedInline(standbyEl);
    standbyEl.pause();
  }, [standbySlot, standbyIndex, slideshowDisabled]);

  // Fallback unlock if browser paused autoplay until user interaction or tab focus
  useEffect(() => {
    if (slideshowDisabled) return;

    const resumeIfPaused = () => {
      const activeEl = videoRefs.current[activeSlot];
      if (activeEl && activeEl.paused) {
        playElement(activeEl);
      }
    };

    window.addEventListener('pointerdown', resumeIfPaused, { passive: true });
    window.addEventListener('keydown', resumeIfPaused, { passive: true });
    document.addEventListener('visibilitychange', resumeIfPaused);

    return () => {
      window.removeEventListener('pointerdown', resumeIfPaused);
      window.removeEventListener('keydown', resumeIfPaused);
      document.removeEventListener('visibilitychange', resumeIfPaused);
    };
  }, [activeSlot, slideshowDisabled, playElement]);

  useEffect(() => {
    return () => {
      if (preloadTimerRef.current !== null) {
        window.clearTimeout(preloadTimerRef.current);
      }
      if (slideTimerRef.current !== null) {
        window.clearTimeout(slideTimerRef.current);
      }
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#040D1A]"
    >
      {/* Base poster backdrop underneath the video slideshow */}
      <div
        className="absolute inset-0 bg-cover bg-center opacity-35 brightness-90"
        style={{
          backgroundImage:
            "url('/assets/aistudio/LOGO_IT_2025_Transparent.png_2K_20261015040545_741c6ff6.jpg')",
        }}
      />

      {/* Double-buffered 7-video slideshow background */}
      {!slideshowDisabled &&
        ([0, 1] as const).map((slot) => {
          const videoSrc = SLIDESHOW_VIDEOS[slotIndexes[slot]];
          const isCurrent = activeSlot === slot;

          return (
            <video
              key={slot}
              ref={(el) => {
                videoRefs.current[slot] = el;
                if (el) enforceMutedInline(el);
              }}
              src={videoSrc}
              muted
              playsInline
              preload={isCurrent || activePlaying ? 'auto' : 'metadata'}
              autoPlay={isCurrent}
              poster="/assets/aistudio/LOGO_IT_2025_Transparent.png_2K_20261015040545_741c6ff6.jpg"
              onLoadedData={() => {
                errorCountRef.current = 0;
                if (isCurrent) {
                  playElement(videoRefs.current[slot]);
                }
              }}
              onCanPlay={() => {
                errorCountRef.current = 0;
                if (isCurrent) {
                  playElement(videoRefs.current[slot]);
                }
              }}
              onPlaying={() => {
                if (isCurrent) {
                  setActivePlaying(true);
                }
              }}
              onEnded={() => advanceToNext(slot, false)}
              onError={() => advanceToNext(slot, true)}
              className={`absolute inset-0 h-full w-full object-cover brightness-[0.95] contrast-[1.08] saturate-[1.15] transition-opacity duration-1000 ease-in-out ${
                isCurrent ? 'opacity-85' : 'opacity-0'
              }`}
            />
          );
        })}

      {/* Futuristic BPO emerald & cyan optical filter tint */}
      <div
        className="absolute inset-0 mix-blend-screen opacity-35"
        style={{
          background:
            'radial-gradient(circle at 18% 20%, rgba(34, 197, 94, 0.22), transparent 46%), radial-gradient(circle at 82% 24%, rgba(14, 165, 233, 0.26), transparent 48%), radial-gradient(circle at 50% 88%, rgba(15, 76, 129, 0.28), transparent 56%)',
        }}
      />

      {/* Light contrast scrim keeping foreground glass cards readable while video animation shines */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#040D1A]/35 via-[#040D1A]/20 to-[#040D1A]/50" />
    </div>
  );
};
