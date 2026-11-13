(() => {
  const id = 'G-H3G949R9PM';
  const preferenceKey = 'website-analytics-consent-v1';

  if (location.hostname !== 'aa.0001.dev' || navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true) return;

  function measurePage() {
    const locationUrl = new URL(location.pathname, location.origin);
    const campaign = new URLSearchParams(location.search);
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_id', 'utm_content', 'utm_term']) {
      const value = campaign.get(key);
      if (value) locationUrl.searchParams.set(key, value);
    }

    let referrer = '';
    try {
      const url = new URL(document.referrer);
      if (url.protocol === 'https:' || url.protocol === 'http:') referrer = url.origin + '/';
    } catch { /* The visit has no valid referrer. */ }

    window.dataLayer ||= [];
    function send() { window.dataLayer.push(arguments); }
    send('consent', 'default', {
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    });
    send('set', 'ads_data_redaction', true);
    send('js', new Date());
    send('config', id, {
      page_location: locationUrl.href,
      page_referrer: referrer,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });

    const tag = document.createElement('script');
    tag.async = true;
    tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
    document.head.append(tag);
  }

  try {
    if (new URLSearchParams(location.search).get('ph') === 'out') {
      localStorage.setItem(preferenceKey, 'denied');
      return;
    }
    const choice = localStorage.getItem(preferenceKey);
    if (choice === 'granted') {
      measurePage();
      return;
    }
    if (choice === 'denied') return;

    const panel = document.querySelector('#aa-analytics-preference');
    if (!panel) return;
    panel.hidden = false;
    panel.addEventListener('click', (event) => {
      const choice = event.target.closest('button')?.value;
      if (choice !== 'granted' && choice !== 'denied') return;
      panel.hidden = true;
      try {
        localStorage.setItem(preferenceKey, choice);
        if (choice === 'granted') measurePage();
      } catch { /* Leave analytics off when preferences cannot be stored. */ }
    });
  } catch { /* Leave analytics off when preferences cannot be read. */ }
})();
