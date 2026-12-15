/* ==========================================================================
   AI Ad Studio TH — Native Mobile App Controller
   Handles:
   - 1-Tap Android PWA Install (beforeinstallprompt) + iOS Add-to-Home-Screen
   - Android APK Download Modal
   - Haptic Feedback (navigator.vibrate) on tab & CTA taps
   - Swipe-left to close mobile sidebar drawer
   - Dynamic Mobile Status Bar theme-color sync (Light <-> Obsidian Dark)
   - Offline/Online connectivity awareness
   ========================================================================== */

(function initMobileAppLayer() {
  if (typeof window === 'undefined') return;

  const DISMISS_KEY = 'ai_ad_studio_mobile_banner_dismissed_v1';
  let deferredInstallPrompt = null;

  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
  const isAndroid = /android/i.test(navigator.userAgent || '');
  const isCapacitorNative = Boolean(window.Capacitor?.isNativePlatform?.());
  const isStandalone =
    isCapacitorNative ||
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator.standalone === true;

  function triggerHaptic(ms = 10) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms);
    } catch {
      /* ignore */
    }
  }

  function syncThemeColorMeta() {
    const isDark =
      document.documentElement.getAttribute('data-theme') === 'dark' ||
      document.body.classList.contains('dark-theme');
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', isDark ? '#0b0d11' : '#f7f7f5');
  }

  // Sync status bar color on load and whenever data-theme changes
  syncThemeColorMeta();
  const themeObserver = new MutationObserver(syncThemeColorMeta);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // Haptic feedback + Mobile Quick Launcher & whole-tile tap delegation
  document.addEventListener('click', (e) => {
    const jumpBtn = e.target.closest?.('[data-mobile-jump]');
    if (jumpBtn) {
      triggerHaptic(12);
      const targetPage = jumpBtn.getAttribute('data-mobile-jump');
      const navTarget =
        document.querySelector(`.side-nav-item[data-page="${targetPage}"]`) ||
        document.querySelector(`[data-mobile-page="${targetPage}"]`);
      navTarget?.click();
      return;
    }

    // On mobile 2x2 tiles, tapping anywhere on the card opens its studio tool
    const moduleCard = e.target.closest?.('.hub-module-card');
    if (moduleCard && !e.target.closest?.('button')) {
      const innerBtn = moduleCard.querySelector('[data-hub-page]');
      if (innerBtn) {
        triggerHaptic(10);
        innerBtn.click();
        return;
      }
    }

    const target = e.target.closest?.('.mob-nav-btn, .workflow-step-btn, .btn-quickstart-primary, .hub-open-btn');
    if (target) triggerHaptic(10);
  });

  // Swipe-left gesture to close mobile sidebar drawer
  const sidebar = document.getElementById('studioSidebar');
  let touchStartX = 0;
  sidebar?.addEventListener(
    'touchstart',
    (e) => {
      touchStartX = e.touches?.[0]?.clientX || 0;
    },
    { passive: true }
  );
  sidebar?.addEventListener(
    'touchend',
    (e) => {
      const endX = e.changedTouches?.[0]?.clientX || 0;
      if (touchStartX - endX > 60) {
        document.getElementById('sidebarCloseBtn')?.click();
      }
    },
    { passive: true }
  );

  // Mobile Install Banner & Modal wiring
  const banner = document.getElementById('mobileInstallBanner');
  const bannerCta = document.getElementById('mobileInstallCta');
  const bannerSub = document.getElementById('mobileInstallSub');
  const bannerClose = document.getElementById('mobileInstallClose');

  const modal = document.getElementById('mobileAppModal');
  const modalBackdrop = document.getElementById('mobileAppBackdrop');
  const modalClose = document.getElementById('mobileAppCloseBtn');
  const openModalBtn = document.getElementById('openMobileAppModalBtn');
  const pwaInstallBtn = document.getElementById('modalInstallPwaBtn');
  const iosGuideBox = document.getElementById('modalIosGuideBox');

  function openMobileAppModal() {
    triggerHaptic(12);
    if (iosGuideBox) iosGuideBox.style.display = isIos ? 'flex' : 'flex';
    modal?.classList.remove('hidden');
  }

  function closeMobileAppModal() {
    modal?.classList.add('hidden');
  }

  openModalBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    openMobileAppModal();
  });
  modalBackdrop?.addEventListener('click', closeMobileAppModal);
  modalClose?.addEventListener('click', closeMobileAppModal);

  async function triggerPwaInstall() {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      if (choice?.outcome === 'accepted') {
        banner?.classList.add('hidden');
        closeMobileAppModal();
      }
      return true;
    }
    openMobileAppModal();
    return false;
  }

  bannerCta?.addEventListener('click', () => {
    triggerHaptic(14);
    triggerPwaInstall();
  });

  pwaInstallBtn?.addEventListener('click', () => {
    triggerHaptic(14);
    if (deferredInstallPrompt) {
      triggerPwaInstall();
    } else if (isIos) {
      alert('บน iPhone/iPad: แตะปุ่ม "แชร์" (สี่เหลี่ยมมีลูกศรชี้ขึ้น) ด้านล่าง Safari แล้วเลือก "เพิ่มไปยังหน้าจอโฮม" (Add to Home Screen)');
    } else {
      alert('บน Chrome มือถือ: แตะปุ่มเมนู ⋮ มุมขวาบน แล้วเลือก "ติดตั้งแอป" (Install app) หรือดาวน์โหลดไฟล์ Android .APK ด้านบนได้เลยครับ');
    }
  });

  bannerClose?.addEventListener('click', () => {
    banner?.classList.add('hidden');
    try {
      sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* ignore */
    }
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (!isStandalone && banner && !sessionStorage.getItem(DISMISS_KEY)) {
      if (bannerSub) bannerSub.textContent = 'แตะติดตั้งลงหน้าจอมือถือ ใช้งานเต็มจอเหมือนแอปจริง';
      banner.classList.remove('hidden');
    }
  });

  window.addEventListener('appinstalled', () => {
    banner?.classList.add('hidden');
    closeMobileAppModal();
  });

  // Show gentle install banner on mobile browsers (iOS / Android) when not already installed
  if (!isStandalone && (isIos || isAndroid) && banner && !sessionStorage.getItem(DISMISS_KEY)) {
    setTimeout(() => {
      if (!isStandalone && !sessionStorage.getItem(DISMISS_KEY)) {
        if (isIos && bannerSub) {
          bannerSub.textContent = 'แตะดูวิธีเพิ่มลงหน้าจอโฮม iPhone (เต็มจอไม่มีแถบเว็บ)';
        } else if (isAndroid && bannerSub && !deferredInstallPrompt) {
          bannerSub.textContent = 'ติดตั้งลง Android (.APK หรือเพิ่มลงหน้าจอโฮม)';
        }
        banner.classList.remove('hidden');
      }
    }, 2800);
  }
})();
