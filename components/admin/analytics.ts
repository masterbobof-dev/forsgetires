import { trackExternal } from '../../externalAnalytics';
import { supabase } from '../../supabaseClient';

export type AnalyticsEventType = 'page_view' | 'view_item' | 'add_to_cart' | 'add_to_wishlist' | 'search' | 'search_empty' | 'search_fixed' | 'purchase' | 'contact';

const getSessionId = () => {
    let sid = sessionStorage.getItem('analytics_session_id');
    if (!sid) {
        sid = 'sess_' + Math.random().toString(36).substring(2, 15);
        sessionStorage.setItem('analytics_session_id', sid);
    }
    return sid;
};

// Хелпер для визначення типу пристрою
const getDeviceInfo = () => {
    const ua = navigator.userAgent;
    let device = 'Desktop';
    if (/(tablet|ipad|playbook|silk)|(android(?!.*mobi))/i.test(ua)) device = 'Tablet';
    else if (/Mobile|Android|iP(hone|od)|IEMobile|BlackBerry|Kindle|Silk-Accelerated|(hpw|web)OS|Opera M(obi|ini)/.test(ua)) device = 'Mobile';

    // Спрощене визначення ОС та Браузера
    let os = 'Unknown OS';
    if (ua.indexOf('Win') !== -1) os = 'Windows';
    if (ua.indexOf('Mac') !== -1) os = 'macOS';
    if (ua.indexOf('Linux') !== -1) os = 'Linux';
    if (ua.indexOf('Android') !== -1) os = 'Android';
    if (ua.indexOf('like Mac') !== -1) os = 'iOS';

    let browser = 'Other';
    if (ua.indexOf('Chrome') !== -1) browser = 'Chrome';
    if (ua.indexOf('Firefox') !== -1) browser = 'Firefox';
    if (ua.indexOf('Safari') !== -1 && ua.indexOf('Chrome') === -1) browser = 'Safari';
    if (ua.indexOf('Edge') !== -1) browser = 'Edge';

    return { device, os, browser, resolution: `${window.screen.width}x${window.screen.height}` };
};

/** where the visitor came from (remembered for the whole visit): google, instagram, another site, or '' = typed the address */
const getSource = () => {
    let src = sessionStorage.getItem('analytics_source');
    if (src === null) {
        const utm = new URLSearchParams(window.location.search).get('utm_source');
        let host = '';
        try { host = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : ''; } catch { /* ignore */ }
        if (host === window.location.hostname.replace(/^www\./, '')) host = '';
        src = (utm || host || '').toLowerCase().slice(0, 80);
        sessionStorage.setItem('analytics_source', src);
    }
    return src;
};

// Кешування геопозиції в межах сесії, щоб не спамити API
const getGeoInfo = async () => {
    const cached = sessionStorage.getItem('analytics_geo');
    if (cached) return JSON.parse(cached);

    try {
        // our own Vercel function (reads Vercel's geolocation headers)
        const res = await fetch('/api/geo');
        if (res.ok) {
            const data = await res.json();
            const geo = { country: data.country || 'Unknown', city: data.city || 'Unknown', region: data.region || null };
            sessionStorage.setItem('analytics_geo', JSON.stringify(geo));
            return geo;
        }
    } catch (e) {
        console.warn('Geo tracking failed');
    }
    return { country: 'Unknown', city: 'Unknown' };
};

// Search/SEO robots that run the page's JavaScript (AhrefsBot, Semrush, headless browsers...).
// Their visits are not shoppers: don't count them and don't spend the database on them.
const IS_BOT = typeof navigator !== 'undefined'
    && (navigator.webdriver === true || /bot|crawl|spider|slurp|headless|lighthouse|google|inspection|preview|render/i.test(navigator.userAgent || ''));

export const logAnalyticsEvent = async (
    eventType: AnalyticsEventType, 
    itemId?: string, 
    itemName?: string, 
    pathName?: string,
    value?: number
) => {
    if (IS_BOT) return;
    trackExternal(eventType, { id: itemId, name: itemName, value, query: eventType === 'search' ? itemName : undefined });
    try {
        const device = getDeviceInfo();
        // a browser that names neither itself nor its system = a robot program, not a shopper
        if (device.browser === 'Other' && device.os === 'Unknown OS') return;
        const geo = await getGeoInfo();

        const payload = {
            session_id: getSessionId(),
            event_type: eventType,
            item_id: itemId || null,
            item_name: itemName || null,
            path_name: pathName || window.location.pathname,
            device_type: device.device,
            browser_name: device.browser,
            os_name: device.os,
            screen_resolution: device.resolution,
            country: geo.country,
            city: geo.city,
            region: geo.region || null,
            referrer: getSource(),
            value: value ?? null,
        };

        // Background insert without awaiting to avoid blocking UI
        supabase.from('analytics_events').insert([payload]).then(({ error }) => { if (error) console.warn('Analytics:', error.message); });
    } catch (e) {
        // Silently fail to not interrupt user experience
        console.warn('Analytics logging failed:', e);
    }
};

/** which way of contacting the shop a link is (null = not a contact link) */
const contactChannel = (href: string): string | null => {
    const h = href.toLowerCase();
    if (h.startsWith('tel:')) return 'Телефон';
    if (h.startsWith('viber:') || h.includes('viber.com') || h.includes('vb.me')) return 'Viber';
    if (h.startsWith('tg:') || /\/\/(t\.me|telegram\.me)\//.test(h)) return 'Telegram';
    if (h.startsWith('mailto:')) return 'Пошта';
    if (h.includes('instagram.com')) return 'Instagram';
    if (h.includes('facebook.com') || h.includes('m.me/')) return 'Facebook';
    if (h.includes('google.com/maps') || h.includes('maps.app.goo.gl') || h.includes('goo.gl/maps')) return 'Карта (як доїхати)';
    return null;
};

/**
 * Counts taps on the shop's phone, Viber, Telegram… anywhere on the site: many buyers do not order online but call.
 * The product page they called from is kept too. Staff pages (admin) are not counted.
 */
export const watchContactClicks = () => {
    if (typeof document === 'undefined' || (window as any).__contactWatch) return;
    (window as any).__contactWatch = true;
    document.addEventListener('click', (e) => {
        const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
        if (!a || window.location.pathname.startsWith('/admin')) return;
        const ch = contactChannel(a.getAttribute('href') || '');
        if (!ch) return;
        const product = window.location.pathname.match(/^\/p\/(\d+)/)?.[1];
        logAnalyticsEvent('contact', product, ch, window.location.pathname);
    }, true);
};
