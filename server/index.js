
import { storesDown } from './dbGuard.js';
import express from 'express';
import cors from 'cors';
import { BetaAnalyticsDataClient } from '@google-analytics/data';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as bookingStore from './bookingStore.js';
import * as eventStore from './eventStore.js';
import * as settingsStore from './settingsStore.js';
import * as paperStore from './paperStore.js';
import * as userStore from './userStore.js';
import * as gcal from './googleCalendar.js';
import * as paypal from './paypal.js';
import { offerOf, offerName, extraLengths, extraPrice } from '../shared/prices.js';
import * as midtrans from './midtrans.js';
import * as xendit from './xendit.js';
import * as mayar from './mayar.js';
import * as mailer from './mailer.js';
import * as notices from './notices.js';
import { moneyFrom } from './money.js';
import * as newYearWriter from './newYearWriter.js';
import * as agent from './agent.js';
import { STATUSES, OFFERED_SERVICE_IDS } from '../shared/bookingFields.js';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import cookieParser from 'cookie-parser';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors({
    origin: [
        'http://localhost:3000',
        'http://127.0.0.1:3000',
        'http://localhost:3100',
        'http://127.0.0.1:3100',
        'https://tarotreadingbymayanov.com',
        'https://www.tarotreadingbymayanov.com',
        'https://mayanov-tarot.onrender.com',
        'https://mayanov-tarot.vercel.app',
        // this project's own preview addresses only (mayanov-tarot-abc123-cptxs-projects),
        // not every site on vercel.app
        /^https:\/\/mayanov-tarot-[a-z0-9]+-cptxs-projects\.vercel\.app$/,
    ],
    methods: ['GET', 'POST', 'PUT', 'OPTIONS', 'DELETE'],
    allowedHeaders: ['Content-Type', 'x-api-key', 'Authorization', 'Authorization-Token']
}));
// (the old tracker's import sends its orders in chunks of up to 500: a bigger allowance there)
// (a New Year Reading's cards photo, already made small in the browser: up to 600 KB of text)
const jsonSmall = express.json(), jsonPhoto = express.json({ limit: '700kb' });
app.use((req, res, next) => (/\/new-year-photo$/.test(req.path) ? jsonPhoto : jsonSmall)(req, res, next));
app.use(cookieParser());
// On the hosted site with no database connection, nothing is read from or saved to the
// local files (they'd vanish): every API call answers 503 until the connection is fixed.
app.use('/api', (req, res, next) => {
    const down = storesDown();
    if (!down.length) return next();
    console.error('[api] refused, database unavailable:', down.join(', '), req.method, req.path);
    res.status(503).json({ error: 'Database unavailable' });
});

// Initialize Analytics Client
let analyticsDataClient;

try {
    const credentialsJson = process.env.GOOGLE_CREDENTIALS_JSON;
    if (credentialsJson) {
        // Vercel / Cloud Environment
        const credentials = JSON.parse(credentialsJson);
        analyticsDataClient = new BetaAnalyticsDataClient({
            credentials
        });
        console.log('[Server] Analytics Client initialized with ENV credentials');
    } else {
        // Local / File-based Environment
        analyticsDataClient = new BetaAnalyticsDataClient();
        console.log('[Server] Analytics Client initialized with FILE credentials');
    }
} catch (error) {
    console.error('[Server] Failed to initialize Analytics Client:', error);
}

// The secret admin passes are signed with. On a hosted server it must be set (JWT_SECRET):
// a default written in this (public) code would let anyone make themselves a pass, so
// without it nobody can sign in. Only a local dev server gets a throwaway one.
const HOSTED = Boolean(process.env.VERCEL || process.env.RENDER || process.env.NODE_ENV === 'production');
const JWT_SECRET = process.env.JWT_SECRET || (HOSTED ? '' : `dev-only-${crypto.randomBytes(16).toString('hex')}`);
if (!JWT_SECRET) console.error('[Server] JWT_SECRET is not set: admin sign-in is switched off');

// Security Middleware: Verify Token
const verifyToken = async (req, res, next) => {
    // Check cookie first, then auth header
    const token = req.cookies.admin_token || req.headers['authorization']?.split(' ')[1];

    if (!token) {
        return res.status(401).json({ error: 'Access denied: No token provided' });
    }
    if (!JWT_SECRET) return res.status(503).json({ error: 'Admin sign-in is not set up on this server' });

    try {
        const verified = jwt.verify(token, JWT_SECRET);
        // removed, or the email was changed: signed out (within 5 minutes everywhere). If the
        // database can't be asked, the pass still counts, as it did before.
        const still = await userStore.isAdmin(verified.email).catch(() => true);
        if (!still) return res.status(401).json({ error: 'Invalid or Expired Token' });
        req.user = verified;
        userStore.touch(verified.email); // last active (at most every 10 minutes; never waited on)
        next();
    } catch (err) {
        res.status(401).json({ error: 'Invalid or Expired Token' });
    }
};

// Admin: a fresh 24-hour token while the admin is being used (the page asks at most every
// 30 minutes, on a click or key), so a session in use never runs out; left unused for 24
// hours, it ends. Only for an admin who still exists (a removed one can't keep renewing).
app.post('/api/admin/renew', verifyToken, async (req, res) => {
    try {
        const email = req.user?.email;
        if (!email || !(await userStore.getUser(email))) return res.status(401).json({ error: 'Invalid or Expired Token' });
        const token = jwt.sign({ email }, JWT_SECRET, { expiresIn: '7d' });
        res.cookie('admin_token', token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'strict',
            maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
        });
        res.set('Cache-Control', 'no-store').json({ token });
    } catch (e) {
        console.error('renew failed:', e);
        res.status(500).json({ error: 'Failed to renew' });
    }
});

app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
        return res.status(400).json({ error: 'Email and password are required' });
    }
    if (!JWT_SECRET) return res.status(503).json({ error: 'Admin sign-in is not set up on this server' });

    try {
        // 5 wrong passwords in a row lock the email for 15 minutes
        const wait = await userStore.lockedFor(email);
        if (wait > 0) {
            const min = Math.ceil(wait / 60_000);
            return res.status(429).json({ error: `Too many wrong passwords. Try again in ${min} minute${min === 1 ? '' : 's'}.` });
        }

        const isValid = await userStore.verifyLogin(email, password);

        if (isValid) {
            await userStore.clearFailures(email);
            userStore.touch(email);
            // Generate JWT
            const token = jwt.sign({ email }, JWT_SECRET, { expiresIn: '7d' });

            // Set HttpOnly Cookie
            res.cookie('admin_token', token, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'strict',
                maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
            });

            return res.json({ success: true, token });
        } else {
            await userStore.recordFailure(email);
            return res.status(401).json({ error: 'Invalid credentials' });
        }

    } catch (error) {
        console.error('[Server] Login error:', error);
        res.status(500).json({ error: 'Login failed' });
    }
});



app.post('/api/logout', (req, res) => {
    res.clearCookie('admin_token');
    res.json({ success: true });
});

// Admin User Management (backed by userStore — Firestore in prod, CSV in dev)

// an email as typed: something@something.something, no spaces or slashes (it's a document id)
const EMAIL_OK = /^[^\s@\/]+@[^\s@\/]+\.[^\s@\/]+$/;

app.post('/api/users/add', verifyToken, async (req, res) => {
    const { email, password, name } = req.body;

    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
    }
    if (password.length < 6) {
        return res.status(400).json({ error: 'At least 6 characters.', field: 'password' });
    }
    if (typeof email !== 'string' || !EMAIL_OK.test(email.trim())) return res.status(400).json({ error: 'This email doesn’t look right.', field: 'email' });

    try {
        await userStore.addUser(email.trim(), password, typeof name === 'string' ? name : '');
        console.log(`[Server] New admin user added: ${email}`);
        res.json({ success: true });
    } catch (e) {
        if (e.code === 'EXISTS') return res.status(400).json({ error: e.message, field: 'email' });
        console.error('[Server] Add User Error:', e);
        res.status(500).json({ error: 'Failed to add user' });
    }
});

app.get('/api/users', verifyToken, async (req, res) => {
    try {
        res.json(await userStore.listUsers());
    } catch (e) {
        console.error('[Server] List Users Error:', e);
        res.status(500).json({ error: 'Failed to list users' });
    }
});

// Every admin with name, since (added) and last active (last dashboard use).
app.get('/api/users/details', verifyToken, async (req, res) => {
    try {
        res.json(await userStore.listUserDetails());
    } catch (e) {
        console.error('[Server] List User Details Error:', e);
        res.status(500).json({ error: 'Failed to list users' });
    }
});

// email → name for "marked paid by Dimas": earlier emails and removed admins too.
app.get('/api/users/names', verifyToken, async (req, res) => {
    try {
        res.json(await userStore.historyNames());
    } catch (e) {
        console.error('[Server] User Names Error:', e);
        res.status(500).json({ error: 'Failed to list names' });
    }
});

// Edit admin: name, email (what they sign in with) and, if given, a new password. Changing
// your own email sends back a fresh pass, so you stay signed in.
app.post('/api/users/update', verifyToken, async (req, res) => {
    const { email, name, newEmail, password } = req.body || {};
    if (!email || typeof email !== 'string') return res.status(400).json({ error: 'Email is required' });
    if (name !== undefined && typeof name !== 'string') return res.status(400).json({ error: 'The name is not valid' });
    if (password !== undefined && password !== '' && (typeof password !== 'string' || password.length < 6)) {
        return res.status(400).json({ error: 'At least 6 characters.', field: 'password' });
    }
    const to = newEmail === undefined ? email : String(newEmail).trim();
    if (to !== email && !EMAIL_OK.test(to)) return res.status(400).json({ error: 'This email doesn’t look right.', field: 'email' });
    try {
        await userStore.updateUser(email, { name, newEmail: to, password });
        console.log(`[Server] Admin updated by ${req.user.email}${to !== email ? ' (email changed)' : ''}${password ? ' (password changed)' : ''}`);
        if (to !== email && email === req.user.email) {
            const token = jwt.sign({ email: to }, JWT_SECRET, { expiresIn: '7d' });
            res.cookie('admin_token', token, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'strict',
                maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
            });
            return res.json({ success: true, token });
        }
        res.json({ success: true });
    } catch (e) {
        if (e.code === 'EXISTS') return res.status(400).json({ error: e.message, field: 'email' });
        if (e.code === 'NOT_FOUND') return res.status(404).json({ error: 'User not found' });
        console.error('[Server] Update User Error:', e);
        res.status(500).json({ error: 'Failed to save' });
    }
});

app.delete('/api/users', verifyToken, async (req, res) => {
    const { email } = req.body;
    const currentUser = req.user.email; // Extracted safely from JWT by verifyToken middleware

    if (!email) {
        return res.status(400).json({ error: 'Email is required' });
    }

    if (email === currentUser) {
        return res.status(400).json({ error: 'Cannot delete your own account' });
    }

    try {
        // Ensure at least one admin remains.
        if (await userStore.userCount() <= 1) {
            return res.status(400).json({ error: 'Cannot delete the only admin user' });
        }

        await userStore.deleteUser(email);
        console.log(`[Server] Admin user deleted: ${email} by ${currentUser}`);
        res.json({ success: true });

    } catch (e) {
        if (e.code === 'NOT_FOUND') return res.status(404).json({ error: 'User not found' });
        console.error('[Server] Delete User Error:', e);
        res.status(500).json({ error: 'Failed to delete user' });
    }
});


// Which website's traffic the dashboard shows: the real site, or the private
// staging copy on Vercel. Anything else (localhost, Picktime pages that share the
// tag) is left out.
const SITE_HOSTS = {
    live: ['tarotreadingbymayanov.com', 'www.tarotreadingbymayanov.com'],
    staging: ['mayanov-tarot.vercel.app'],
};

app.get('/api/analytics', verifyToken, async (req, res) => {
    try {
        // not a secret (the dashboard ships it too) — default it so the server works
        // without the env var
        const propertyId = process.env.GA4_PROPERTY_ID || '386315459';
        const { endDate } = req.query;
        const site = req.query.site === 'staging' ? 'staging' : 'live';
        // Analytics reset: never count anything before the reset date
        const since = await settingsStore.getAnalyticsSince();
        const startDate = since && since > req.query.startDate ? since : req.query.startDate;
        if (since && endDate && since > endDate) {
            // the whole range is before the reset — nothing to count
            return res.json({ reports: Array.from({ length: 5 }, () => ({ rows: [] })), whatsapp: [{ rows: [] }, { rows: [] }], form: [{ rows: [] }], journey: Array.from({ length: 5 }, () => ({ rows: [] })), since, site });
        }

        if (!propertyId) {
            return res.status(500).json({ error: "Server missing 'GA4_PROPERTY_ID' configuration." });
        }

        console.log(`[Server] Fetching GA4 data for Property: ${propertyId} (${startDate} to ${endDate})`);

        console.log(`[Server] Fetching GA4 Batch Data for Property: ${propertyId} (${startDate} to ${endDate})`);

        const requestBody = {
            property: `properties/${propertyId}`,
            requests: [
                // 0: Daily Visits Trend
                {
                    dateRanges: [{ startDate, endDate }],
                    dimensions: [{ name: 'date' }, { name: 'country' }],
                    metrics: [{ name: 'sessions' }],
                    orderBys: [{ dimension: { orderType: 'ALPHANUMERIC', dimensionName: 'date' } }]
                },
                // 1: Locations
                {
                    dateRanges: [{ startDate, endDate }],
                    dimensions: [{ name: 'country' }, { name: 'city' }],
                    metrics: [{ name: 'activeUsers' }],
                    limit: 10,
                    orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }]
                },
                // 2: Device Categories
                {
                    dateRanges: [{ startDate, endDate }],
                    dimensions: [{ name: 'deviceCategory' }],
                    metrics: [{ name: 'activeUsers' }],
                    orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }]
                },
                // 3: Summary Totals
                {
                    dateRanges: [{ startDate, endDate }],
                    metrics: [
                        { name: 'sessions' },
                        { name: 'userEngagementDuration' },
                        { name: 'bounceRate' },
                        { name: 'activeUsers' }
                    ]
                },
                // 4: Service engagement per service (item-scoped metrics, since itemName
                // can't be combined with eventCount): card views, "Pesan" clicks, bookings
                {
                    dateRanges: [{ startDate, endDate }],
                    dimensions: [{ name: 'itemName' }],
                    metrics: [{ name: 'itemsViewed' }, { name: 'itemsCheckedOut' }, { name: 'itemsPurchased' }]
                }
            ]
        };

        // Only count the chosen site (localhost and other test hosts are never counted).
        // Every report gets the same hostName filter.
        const hostFilter = { filter: { fieldName: 'hostName', inListFilter: { values: SITE_HOSTS[site] } } };
        requestBody.requests.forEach((r) => { r.dimensionFilter = hostFilter; });

        // WhatsApp clicks (the 'contact' event, see trackWhatsApp): per place (sent as
        // link_text, a built-in dimension) and the total, with how many people clicked.
        // Its own batch (a batch holds at most 5 reports), and allowed to fail without
        // taking the rest of the dashboard down.
        const contactOnly = { andGroup: { expressions: [hostFilter, { filter: { fieldName: 'eventName', stringFilter: { value: 'contact' } } }] } };
        const whatsappBody = {
            property: `properties/${propertyId}`,
            requests: [
                { dateRanges: [{ startDate, endDate }], dimensions: [{ name: 'linkText' }], metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }], dimensionFilter: contactOnly },
                { dateRanges: [{ startDate, endDate }], metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }], dimensionFilter: contactOnly },
            ],
        };

        // The booking form, step by step (form_open … form_done, see trackFormStep) and
        // the payments that didn't go through (payment_issue): counts per event and
        // link_text (the market, or "market:reason"). Also its own batch, allowed to fail.
        const formEvents = ['form_open', 'form_schedule', 'form_details', 'form_review', 'form_done', 'payment_issue'];
        const formBody = {
            property: `properties/${propertyId}`,
            requests: [{
                dateRanges: [{ startDate, endDate }],
                dimensions: [{ name: 'eventName' }, { name: 'linkText' }],
                metrics: [{ name: 'eventCount' }],
                dimensionFilter: { andGroup: { expressions: [hostFilter, { filter: { fieldName: 'eventName', inListFilter: { values: formEvents } } }] } },
            }],
        };

        // The visit beyond the form: which "Book" buttons get pressed (book_click) and
        // where the visitors who booked first pressed one (booked_via), FAQ questions
        // opened, site-version switches (with the visitor's country) and how far down
        // the page people get (section_view). All per link_text, like above; its own
        // batch, allowed to fail.
        const only = (name) => ({ andGroup: { expressions: [hostFilter, { filter: { fieldName: 'eventName', stringFilter: { value: name } } }] } });
        const range = [{ startDate, endDate }];
        const journeyBody = {
            property: `properties/${propertyId}`,
            requests: [
                { dateRanges: range, dimensions: [{ name: 'linkText' }], metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }], dimensionFilter: only('book_click') },
                { dateRanges: range, dimensions: [{ name: 'linkText' }], metrics: [{ name: 'eventCount' }], dimensionFilter: only('booked_via') },
                { dateRanges: range, dimensions: [{ name: 'linkText' }], metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }], dimensionFilter: only('faq_open'), limit: 50, orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }] },
                { dateRanges: range, dimensions: [{ name: 'linkText' }, { name: 'country' }], metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }], dimensionFilter: only('region_switch') },
                { dateRanges: range, dimensions: [{ name: 'linkText' }], metrics: [{ name: 'totalUsers' }], dimensionFilter: only('section_view') },
            ],
        };

        // Run the Batch Reports
        const [[response], whatsapp, form, journey] = await Promise.all([
            analyticsDataClient.batchRunReports(requestBody),
            analyticsDataClient.batchRunReports(whatsappBody).then(([r]) => r.reports, (e) => {
                console.error('[Server] WhatsApp clicks report failed:', e.message);
                return null;
            }),
            analyticsDataClient.batchRunReports(formBody).then(([r]) => r.reports, (e) => {
                console.error('[Server] Booking form report failed:', e.message);
                return null;
            }),
            analyticsDataClient.batchRunReports(journeyBody).then(([r]) => r.reports, (e) => {
                console.error('[Server] Visit journey report failed:', e.message);
                return null;
            }),
        ]);

        console.log("[Server] Data fetched successfully.");
        // The Node.js client returns an array [response, request, raw].
        // The response object contains { reports: [...] }
        res.json({ ...response, whatsapp, form, journey, since, site });

    } catch (error) {
        console.error("[Server] Error fetching analytics:", error);
        res.status(500).json({
            error: "Failed to fetch analytics data",
            details: error.message
        });
    }
});

// Analytics reset (dashboard counts only from that date; GA data isn't deleted).
app.get('/api/admin/analytics/reset', verifyToken, async (req, res) => {
    try { res.json({ since: await settingsStore.getAnalyticsSince() }); }
    catch (e) { res.status(500).json({ error: 'Failed to read reset date' }); }
});
app.post('/api/admin/analytics/reset', verifyToken, async (req, res) => {
    try {
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
        res.json({ since: await settingsStore.setAnalyticsSince(today) });
    } catch (e) {
        console.error('analytics reset failed:', e);
        res.status(500).json({ error: 'Failed to reset analytics' });
    }
});
app.delete('/api/admin/analytics/reset', verifyToken, async (req, res) => {
    try { res.json({ since: await settingsStore.setAnalyticsSince(null) }); }
    catch (e) { res.status(500).json({ error: 'Failed to undo reset' }); }
});

// ------------------------------------------------------------------
// BOOKINGS
// ------------------------------------------------------------------

// ---- Events & Collaborations (public list + admin editing) ----
app.get('/api/events', async (req, res) => {
    try {
        // The public site may use a ~1 min cached copy; the admin dashboard asks with
        // ?fresh=… and must always get the live list (no browser or CDN cache).
        res.set('Cache-Control', req.query.fresh ? 'no-store' : 'public, max-age=60, s-maxage=60');
        res.json({ events: await eventStore.listEvents() });
    } catch (e) {
        console.error('events list failed:', e);
        res.status(500).json({ error: 'Failed to load events' });
    }
});

app.post('/api/admin/events', verifyToken, async (req, res) => {
    const { value, error } = eventStore.validate(req.body);
    if (error) return res.status(400).json({ error });
    try {
        res.status(201).json(await eventStore.createEvent(value));
    } catch (e) {
        console.error('event create failed:', e);
        res.status(500).json({ error: 'Failed to add event' });
    }
});

app.put('/api/admin/events/:id', verifyToken, async (req, res) => {
    const { value, error } = eventStore.validate(req.body);
    if (error) return res.status(400).json({ error });
    try {
        const ev = await eventStore.updateEvent(req.params.id, value);
        if (!ev) return res.status(404).json({ error: 'Event not found' });
        res.json(ev);
    } catch (e) {
        console.error('event update failed:', e);
        res.status(500).json({ error: 'Failed to update event' });
    }
});

// Reorder within a year: { dir: 'up' | 'down' } → the full, re-sorted list.
app.post('/api/admin/events/:id/move', verifyToken, async (req, res) => {
    const dir = req.body?.dir;
    if (dir !== 'up' && dir !== 'down') return res.status(400).json({ error: "dir must be 'up' or 'down'" });
    try {
        const events = await eventStore.moveEvent(req.params.id, dir);
        if (!events) return res.status(404).json({ error: 'Event not found' });
        res.json({ events });
    } catch (e) {
        console.error('event move failed:', e);
        res.status(500).json({ error: 'Failed to move event' });
    }
});

app.delete('/api/admin/events/:id', verifyToken, async (req, res) => {
    try {
        if (!(await eventStore.deleteEvent(req.params.id))) return res.status(404).json({ error: 'Event not found' });
        res.json({ ok: true });
    } catch (e) {
        console.error('event delete failed:', e);
        res.status(500).json({ error: 'Failed to delete event' });
    }
});

// Public: which time slots are already taken on a date (no personal data).
app.get('/api/availability', async (req, res) => {
    const date = String(req.query.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({ error: 'Invalid date' });
    }
    try {
        // shared for 30 s by every visitor looking at the same day (one database read for
        // them all); a booking still checks the time is free when it's made
        res.set('Cache-Control', 'public, max-age=0, s-maxage=30');
        res.json({ date, taken: await bookingStore.getTakenSlots(date) });
    } catch (e) {
        console.error('availability failed:', e);
        res.status(500).json({ error: 'Failed to load availability' });
    }
});

// ---- Prices (Settings › Prices; shared/prices.js, server/settingsStore.js) ----
// what the website shows and the booking form offers
app.get('/api/prices', async (req, res) => {
    try {
        const { prices } = await settingsStore.getPrices();
        // (a copy up to 30 s old will do, except for the form asking again: ?fresh)
        res.set('Cache-Control', req.query.fresh ? 'no-store' : 'public, max-age=0, s-maxage=30').json({ prices });
    } catch (e) {
        console.error('prices failed:', e);
        res.status(500).json({ error: 'Failed to load prices' });
    }
});
app.get('/api/admin/prices', verifyToken, async (req, res) => {
    try { res.set('Cache-Control', 'no-store').json(await settingsStore.getPrices()); }
    catch (e) { console.error('prices failed:', e); res.status(500).json({ error: 'Failed to load prices' }); }
});
app.put('/api/admin/prices', verifyToken, async (req, res) => {
    try {
        const me = adminOf(req);
        const user = await userStore.getUser(me).catch(() => null); // (the name shown beside "Changed")
        res.json(await settingsStore.setPrices(req.body?.changes, req.body?.was, user?.name || me.split('@')[0]));
    } catch (e) {
        if (e.code === 'BAD_PRICE') return res.status(400).json({ error: 'BAD_PRICE' });
        if (e.code === 'STALE') return res.status(409).json({ error: 'STALE' });
        console.error('save prices failed:', e);
        res.status(500).json({ error: 'Failed to save prices' });
    }
});

// What the booking form asks for ({ offer: 'chat3', shownPrice: 315000 }), with today's name,
// length and price. The amount is always ours: one that isn't sold (any more), or whose price
// changed since the form showed it, is refused, and the form shows the new prices. Answers
// the request itself and returns null then.
async function orderedOffer(req, res, cur) {
    let prices;
    try { ({ prices } = await settingsStore.getPrices()); }
    catch (e) { console.error('prices failed:', e); res.status(500).json({ error: 'Failed to load prices' }); return null; }
    const offer = offerOf(prices, cur, req.body?.offer);
    if (!offer) { res.status(409).json({ error: 'NOT_SOLD' }); return null; }
    if (Number(req.body.shownPrice) !== offer.amount) { res.status(409).json({ error: 'PRICE_CHANGED' }); return null; }
    return { ...offer, name: offerName(offer, cur), scheduled: offer.durationMin > 0 };
}
// how a chat is answered, as the customer chose ('whatsapp' unless it's by email)
const answerByOf = (offer, body) => (offer.serviceId === 'chat' ? { answerBy: body?.answerBy === 'email' ? 'email' : 'whatsapp' } : {});

// Calls and meetups are sent a calendar invite (server/googleCalendar.js), and a chat may be
// answered by email, so those bookings must carry an email ("Email: …" in the contact line
// the form builds). Everything read in English is confirmed by email, so it needs one too.
const missingEmail = (offer, body, global) =>
    (global || offer.scheduled || answerByOf(offer, body).answerBy === 'email')
    && !/Email:\s*[^\s@·]+@[^\s@·]+\.[^\s@·]{2,}/.test(String(body?.contact || ''));

// Bookings are for ages 18 and over (the form checks too; this catches anything else).
const underAge = (dob) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dob || ''));
    return !!m && new Date(+m[1] + 18, +m[2] - 1, +m[3]) > new Date();
};

// Public: create a booking.
app.post('/api/bookings', async (req, res) => {
    const { date, time, name, dob, contact, question } = req.body || {};
    const market = req.body?.market === 'ID' ? 'ID' : 'Global';
    if (!name || !contact) return res.status(400).json({ error: 'Missing required fields' });
    const offer = await orderedOffer(req, res, market === 'ID' ? 'idr' : 'usd');
    if (!offer) return;
    if (missingEmail(offer, req.body, market === 'Global')) return res.status(400).json({ error: 'EMAIL_REQUIRED' });
    if (underAge(req.body?.dob)) return res.status(400).json({ error: 'UNDER_18' });
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({ error: 'Invalid date' });
    }
    if (time && !/^\d{2}:\d{2}$/.test(time)) {
        return res.status(400).json({ error: 'Invalid time' });
    }
    if (offer.scheduled && !(date && time)) return res.status(400).json({ error: 'Missing date or time' });
    try {
        const booking = await bookingStore.createBooking({
            serviceId: offer.serviceId,
            serviceName: offer.name,
            price: market === 'ID' ? `Rp ${offer.amount}` : `$${offer.amount}`,
            ...answerByOf(offer, req.body),
            date: offer.scheduled ? date : '',
            time: offer.scheduled ? time : '',
            durationMin: offer.durationMin,
            name: String(name).slice(0, 120),
            dob: /^\d{4}-\d{2}-\d{2}$/.test(String(dob || '')) ? String(dob) : '',
            contact: String(contact).slice(0, 160),
            question: String(question || '').slice(0, 2000),
            market,
            // a call or meetup isn't paid yet: it holds its time (pending)
            // and the customer's invite waits until it's marked paid (bookingStore.updatePayment)
            ...(offer.scheduled ? { status: 'pending', inviteOnPay: true } : {}),
            // a global booking (paid on a PayPal link or as arranged) stays pending + unpaid
            // until it's marked paid, then it's confirmed; unpaid after an hour, it's cancelled
            ...(market !== 'ID' ? { status: 'pending', confirmOnPay: true, holdUntil: bookingStore.payBy() } : {}),
        });
        res.status(201).json(booking);
    } catch (e) {
        if (e.code === 'BAD_FIELD') return res.status(400).json({ error: e.message });
        if (e.code === 'SLOT_TAKEN') return res.status(409).json({ error: 'SLOT_TAKEN' });
        console.error('Booking create failed:', e);
        res.status(500).json({ error: 'Failed to create booking' });
    }
});

// Public: PayPal Checkout for the global readings (server/paypal.js). The form asks
// for the client id, has the order made here, and hands it back once the visitor has
// approved it; the capture is checked and only then saved, as a paid booking.
app.get('/api/paypal/config', (req, res) => {
    if (!paypal.configured()) return res.json({ enabled: false });
    res.json({ enabled: true, ...paypal.publicConfig() });
});

app.post('/api/paypal/orders', async (req, res) => {
    if (!paypal.configured()) return res.status(503).json({ error: 'PayPal not configured' });
    const { date, time, name, dob, contact, question } = req.body || {};
    if (!name || !contact) return res.status(400).json({ error: 'Missing required fields' });
    const reading = await orderedOffer(req, res, 'usd');
    if (!reading) return;
    const value = reading.amount.toFixed(2); // what PayPal charges ("45.00")
    // a session is for a time: check it before anything is charged
    if (reading.scheduled && (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || !/^\d{2}:\d{2}$/.test(String(time)))) {
        return res.status(400).json({ error: 'Missing date or time' });
    }
    if (missingEmail(reading, req.body, true)) return res.status(400).json({ error: 'EMAIL_REQUIRED' });
    if (underAge(req.body?.dob)) return res.status(400).json({ error: 'UNDER_18' });
    let id;
    try {
        id = await paypal.createOrder(reading.id, reading.name, value);
    } catch (e) {
        console.error('PayPal order failed:', e.message);
        return res.status(502).json({ error: 'Could not start the payment' });
    }
    // the booking is saved now, pending + unpaid (in the dashboard), until PayPal says it's
    // paid (a live session's slot is held meanwhile, so nobody else takes it); unpaid after
    // an hour, it's cancelled. Closing PayPal's window leaves it so; trying again in the
    // same form (`replaces`: the order tried before) reuses it rather than saving another.
    const details = {
        name: String(name).slice(0, 120),
        dob: /^\d{4}-\d{2}-\d{2}$/.test(String(dob || '')) ? String(dob) : '',
        contact: String(contact).slice(0, 160),
        question: String(question || '').slice(0, 2000),
        ...answerByOf(reading, req.body),
    };
    try {
        const prev = req.body?.replaces ? await bookingStore.findByPayPalOrder(String(req.body.replaces).slice(0, 64)) : null;
        const open = prev?.holdOnly && prev.status === 'pending' && prev.paymentStatus !== 'paid'
            && Date.parse(prev.holdUntil || '') >= Date.now();
        if (open) {
            const same = prev.offer === reading.id && prev.amountDue === value
                && (prev.date || '') === (reading.scheduled ? date : '') && (prev.time || '') === (reading.scheduled ? time : '');
            if (same) {
                await bookingStore.updateHold(prev.id, { ...details, paypalOrderId: id });
                return res.status(201).json({ id });
            }
            await bookingStore.releaseHold(prev, 'closed'); // another service or time now: this one's let go
        }
    } catch (e) {
        console.error('PayPal retry check failed:', e.message); // a new booking is saved below
    }
    {
        try {
            await bookingStore.createBooking({
                serviceId: reading.serviceId,
                serviceName: reading.name,
                offer: reading.id, // what the payment must be for (shared/prices.js)
                date: reading.scheduled ? date : '',
                time: reading.scheduled ? time : '',
                durationMin: reading.durationMin,
                ...details,
                market: 'Global',
                status: 'pending',
                holdOnly: true,
                holdUntil: bookingStore.payBy(),
                amountDue: value,
                paypalOrderId: id,
                skipCalendar: true,
            });
        } catch (e) {
            if (e.code === 'BAD_FIELD') return res.status(400).json({ error: e.message });
            if (e.code === 'SLOT_TAKEN') return res.status(409).json({ error: 'SLOT_TAKEN' });
            console.error('PayPal hold failed:', e);
            return res.status(500).json({ error: 'Failed to start booking' });
        }
    }
    res.status(201).json({ id });
});

// PayPal's window closed without paying: a live session's slot is let go straight away
app.post('/api/paypal/orders/:id/release', async (req, res) => {
    try {
        const hold = await bookingStore.findByPayPalOrder(String(req.params.id || '').slice(0, 64));
        if (hold?.holdOnly) await bookingStore.releaseHold(hold);
        res.json({ ok: true });
    } catch (e) {
        console.error('PayPal release failed:', e.message);
        res.json({ ok: false }); // the hold runs out on its own
    }
});

// "payment received" email, once per booking, for a global booking paid with PayPal or
// marked Paid in the dashboard. Indonesian bookings get none: they're followed up on
// WhatsApp. Awaited before answering (a serverless function stops once it has
// answered); a failed email never undoes anything.
const paidAmount = (b) => b.amountDue || (b.currency === 'USD' && b.amount ? (Number.isInteger(b.amount) ? String(b.amount) : b.amount.toFixed(2)) : '');
async function emailPaid(booking) {
    try {
        if (!booking?.id || mailer.isIndonesian(booking) || booking.paidEmailSentAt || !mailer.emailOf(booking.contact)) return;
        if (!(await bookingStore.claimOnce(`paidmail_${booking.ref || booking.id}`))) return;
        if (await mailer.sendPaid(booking, paidAmount(booking))) {
            const st = await bookingStore.markPaidEmailSent(booking.id);
            if (st) booking.paidEmailSentAt = st.paidEmailSentAt;
        }
    } catch (e) {
        console.error('[mail] paid email failed:', booking.id, e.message);
    }
}

app.post('/api/paypal/orders/:id/capture', async (req, res) => {
    if (!paypal.configured()) return res.status(503).json({ error: 'PayPal not configured' });
    const orderId = String(req.params.id || '').slice(0, 64);
    const { name, dob, contact, question } = req.body || {};
    // checked before taking the money, so a bad form never ends in a paid order with no booking
    // (an email reading's question comes by replying to the confirmation email)
    if (!name || !contact || missingEmail({ scheduled: true }, req.body, true)) {
        return res.status(400).json({ error: 'Missing required fields' });
    }
    // the pending booking made with the order: it says what was bought and for how much (a price
    // changed meanwhile doesn't touch it); a session's slot must still be its own, or the
    // payment isn't taken
    let hold = null;
    try {
        hold = await bookingStore.findByPayPalOrder(orderId);
        if (hold && !hold.holdOnly) return res.json(hold); // a retried request, already booked
        if (!hold || !(await bookingStore.holdStillFree(hold))) return res.status(409).json({ error: 'SLOT_TAKEN' });
    } catch (e) {
        console.error('PayPal hold check failed:', orderId, e.message);
        return res.status(500).json({ error: 'CAPTURE_FAILED' });
    }
    let paid;
    try {
        paid = await paypal.captureOrder(orderId);
    } catch (e) {
        console.error('PayPal capture failed:', orderId, e.message, e.issue || '');
        // INSTRUMENT_DECLINED: the buyer can pick another card/account and try again
        return res.status(402).json({ error: e.issue === 'INSTRUMENT_DECLINED' ? 'DECLINED' : 'CAPTURE_FAILED' });
    }
    if (!paid.completed || paid.offerId !== hold.offer || paid.amount !== hold.amountDue) {
        console.error('PayPal capture mismatch:', orderId, paid);
        return res.status(402).json({ error: 'CAPTURE_FAILED' });
    }
    try {
        // the pending booking becomes confirmed and paid (a session goes on the calendar)
        const booking = await bookingStore.confirmPaidHold(hold, {
            name: String(name).slice(0, 120),
            dob: /^\d{4}-\d{2}-\d{2}$/.test(String(dob || '')) ? String(dob) : '',
            contact: String(contact).slice(0, 160),
            question: String(question || '').slice(0, 2000),
            ...answerByOf(hold, req.body),
            paymentMethod: paypal.SIMULATE ? 'PayPal (simulated)' : 'PayPal',
            paypalCaptureId: paid.captureId,
            paypalPayer: paid.payerEmail,
            paidAt: new Date().toISOString(),
        });
        // Sent before answering (a serverless function stops once it has answered), once
        // per booking; a failed email never undoes the booking.
        await emailPaid(booking);
        await notices.notifyNewBooking(booking, hold.amountDue);
        res.status(201).json(booking);
    } catch (e) {
        // paid but not saved: keep every detail in the log so it can be entered by hand
        console.error('PAID BUT NOT SAVED:', orderId, paid.captureId, JSON.stringify(req.body), e);
        res.status(500).json({ error: 'SAVE_FAILED', captureId: paid.captureId });
    }
});

// Public: Midtrans Snap for the Indonesian bookings (server/midtrans.js). Checkout
// holds the slot and opens a payment; the booking turns real (paid, in the dashboard,
// on the calendar) once Midtrans confirms it — by its notification or the visitor's
// own check, whichever lands first — and a failed or expired payment frees the slot.
async function settleMidtrans(orderId) {
    const booking = await bookingStore.findByMidtransOrder(orderId);
    if (!booking) return { state: 'failed' };
    if (!booking.holdOnly) return { state: booking.status === 'cancelled' ? 'failed' : 'paid', booking };
    if (booking.status === 'cancelled' && booking.cancelReason !== 'unpaid') return { state: 'failed' };
    const st = await midtrans.getStatus(orderId);
    if (st.state === 'paid') {
        if (st.amount !== booking.amountDue) {
            console.error('Midtrans amount mismatch:', orderId, st.amount, booking.amountDue);
            return { state: 'pending' };
        }
        const paid = await bookingStore.confirmPaidHold(booking, {
            paymentMethod: `Midtrans · ${st.method}`,
            midtransTransactionId: st.transactionId,
            paidAt: new Date().toISOString(),
        });
        await notices.notifyNewBooking(paid, st.amount); // (once, whichever check lands first)
        return { state: 'paid', booking: paid };
    }
    if (st.state === 'failed') {
        await bookingStore.releaseHold(booking, 'failed');
        return { state: 'failed' };
    }
    return { state: 'pending' };
}

app.get('/api/midtrans/config', (req, res) => {
    if (ID_PAYMENT_MANUAL || !midtrans.configured() || invoiceGateway()) return res.json({ enabled: false });
    res.json({ enabled: true, ...midtrans.publicConfig() });
});

// Checks an Indonesian checkout's details and holds its slot while it's paid (hidden
// from the dashboard and calendar until then). Answers the request itself and returns
// null when it can't; otherwise the quote, the order id and the hold.
async function holdForPayment(req, res, provider, extra) {
    const { date, time, name, dob, contact, question } = req.body || {};
    if (!name || !contact) { res.status(400).json({ error: 'Missing required fields' }); return null; }
    const q = await orderedOffer(req, res, 'idr');
    if (!q) return null;
    if (missingEmail(q, req.body, false)) { res.status(400).json({ error: 'EMAIL_REQUIRED' }); return null; }
    if (underAge(req.body?.dob)) { res.status(400).json({ error: 'UNDER_18' }); return null; }
    if (q.scheduled && (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || !/^\d{2}:\d{2}$/.test(String(time)))) {
        res.status(400).json({ error: 'Missing date or time' }); return null;
    }
    const orderId = `MYV-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`.toUpperCase();
    try {
        const hold = await bookingStore.createBooking({
            serviceId: q.serviceId,
            serviceName: q.name,
            ...answerByOf(q, req.body),
            date: q.scheduled ? date : '',
            time: q.scheduled ? time : '',
            durationMin: q.durationMin,
            name: String(name).slice(0, 120),
            dob: /^\d{4}-\d{2}-\d{2}$/.test(String(dob || '')) ? String(dob) : '',
            contact: String(contact).slice(0, 160),
            question: String(question || '').slice(0, 2000),
            market: 'ID',
            status: 'pending',
            holdOnly: true,
            holdUntil: bookingStore.payBy(),
            amountDue: q.amount,
            ...extra(orderId),
            skipCalendar: true,
        });
        return { q, orderId, hold };
    } catch (e) {
        if (e.code === 'SLOT_TAKEN') { res.status(409).json({ error: 'SLOT_TAKEN' }); return null; }
        console.error(`${provider} hold failed:`, e);
        res.status(500).json({ error: 'Failed to start booking' });
        return null;
    }
}

app.post('/api/midtrans/checkout', async (req, res) => {
    if (ID_PAYMENT_MANUAL || !midtrans.configured() || invoiceGateway()) return res.status(503).json({ error: 'Midtrans not configured' });
    const held = await holdForPayment(req, res, 'Midtrans', (orderId) => ({ midtransOrderId: orderId }));
    if (!held) return;
    const { q, orderId, hold } = held;
    const { name, phone, email } = req.body;
    try {
        const token = await midtrans.createTransaction({
            orderId,
            amount: q.amount,
            item: { id: q.id, name: q.name },
            customer: {
                first_name: String(name).slice(0, 50),
                ...(phone ? { phone: String(phone).slice(0, 20) } : {}),
                ...(email ? { email: String(email).slice(0, 80) } : {}),
            },
        });
        res.status(201).json({ token, orderId });
    } catch (e) {
        console.error('Midtrans checkout failed:', e.message);
        await bookingStore.releaseHold(hold).catch(() => {});
        res.status(502).json({ error: 'Could not start the payment' });
    }
});

// the visitor's own check (after the payment window closes, or while they're paying)
app.get('/api/midtrans/status/:orderId', async (req, res) => {
    if (!midtrans.configured()) return res.status(503).json({ error: 'Midtrans not configured' });
    try {
        const { state, booking } = await settleMidtrans(String(req.params.orderId).slice(0, 64));
        res.json({ state, ...(booking ? { ref: booking.ref } : {}) });
    } catch (e) {
        console.error('Midtrans status failed:', e.message);
        res.json({ state: 'pending' });
    }
});

// the visitor went back or closed the form before paying: cancel that payment with
// Midtrans, then free the slot (unless it was paid just now — then it's confirmed)
app.post('/api/midtrans/release/:orderId', async (req, res) => {
    if (!midtrans.configured()) return res.status(503).json({ error: 'Midtrans not configured' });
    const orderId = String(req.params.orderId).slice(0, 64);
    try {
        const settled = await settleMidtrans(orderId);
        if (settled.state !== 'pending') return res.json({ state: settled.state });
        const booking = await bookingStore.findByMidtransOrder(orderId);
        if (booking && await midtrans.cancel(orderId)) await bookingStore.releaseHold(booking);
        res.json({ state: 'failed' });
    } catch (e) {
        console.error('Midtrans release failed:', orderId, e.message);
        res.json({ state: 'pending' }); // the hold runs out on its own
    }
});

// Midtrans's notification (set as the Payment Notification URL in its dashboard); it
// retries until it gets a 2xx, so a failure here is answered with a 500
app.post('/api/midtrans/notify', async (req, res) => {
    if (!midtrans.configured() || !midtrans.validNotification(req.body)) return res.status(403).json({ error: 'Invalid' });
    try {
        await settleMidtrans(String(req.body.order_id));
        res.json({ ok: true });
    } catch (e) {
        console.error('Midtrans notification failed:', req.body.order_id, e.message);
        res.status(500).json({ error: 'Retry' });
    }
});

// Public: the Indonesian bookings paid on a gateway's own page — Mayar (server/mayar.js)
// or Xendit (server/xendit.js) — the alternative to Midtrans with the same steps:
// checkout holds the slot and opens a payment on the gateway's page; the booking turns
// real once the gateway confirms it (its webhook or the visitor's own check); a closed
// or expired payment frees the slot. Each has its own /api/<gateway>/… routes.
const GATEWAYS = {
    mayar: {
        mod: mayar, label: 'Mayar',
        findByOrder: bookingStore.findByMayarOrder,
        invoiceOf: (b) => b.mayarInvoiceId,
        orderFields: (orderId) => ({ mayarOrderId: orderId }),
        saveInvoice: (id, inv) => bookingStore.setMayarInvoice(id, inv.invoiceId, inv.transactionId),
        paidFields: (st) => ({ mayarPaymentId: st.transactionId }),
    },
    xendit: {
        mod: xendit, label: 'Xendit',
        findByOrder: bookingStore.findByXenditOrder,
        invoiceOf: (b) => b.xenditInvoiceId,
        orderFields: (orderId) => ({ xenditOrderId: orderId }),
        saveInvoice: (id, inv) => bookingStore.setXenditInvoice(id, inv.invoiceId),
        paidFields: (st) => ({ xenditPaymentId: st.transactionId }),
    },
};
// Sasa (28 Dec 2026): Indonesian bookings are paid by hand (QRIS or bank transfer, the proof on
// WhatsApp), on staging and once live, whatever gateway keys are set. No gateway opens a new
// payment; one already opened can still finish (its status and webhook routes stay).
const ID_PAYMENT_MANUAL = true;
/** the gateway the Indonesian form pays with right now (instead of Midtrans), or null */
const invoiceGateway = () => (ID_PAYMENT_MANUAL ? null : mayar.active() ? 'mayar' : xendit.active() ? 'xendit' : null);

async function settleInvoice(gw, orderId) {
    const booking = await gw.findByOrder(orderId);
    if (!booking) return { state: 'failed' };
    if (!booking.holdOnly) return { state: booking.status === 'cancelled' ? 'failed' : 'paid', booking };
    if (booking.status === 'cancelled' && booking.cancelReason !== 'unpaid') return { state: 'failed' };
    if (!gw.invoiceOf(booking)) return { state: 'pending' }; // its payment is still being opened
    const st = await gw.mod.getStatus(gw.invoiceOf(booking));
    if (st.state === 'paid') {
        if (st.amount !== booking.amountDue) {
            console.error(`${gw.label} amount mismatch:`, orderId, st.amount, booking.amountDue);
            return { state: 'pending' };
        }
        const paid = await bookingStore.confirmPaidHold(booking, {
            paymentMethod: st.method ? `${gw.label} · ${st.method}` : gw.label,
            ...gw.paidFields(st),
            paidAt: new Date().toISOString(),
        });
        await notices.notifyNewBooking(paid, st.amount); // (once, whichever check lands first)
        return { state: 'paid', booking: paid };
    }
    if (st.state === 'failed') {
        await bookingStore.releaseHold(booking, 'failed');
        return { state: 'failed' };
    }
    return { state: 'pending' };
}

// which gateway (if any) the Indonesian form uses; kept at Xendit's address, which the
// form has always asked
app.get('/api/xendit/config', (req, res) => {
    const name = invoiceGateway();
    res.json(name ? { enabled: true, provider: name, test: GATEWAYS[name].mod.testMode() } : { enabled: false });
});

for (const [name, gw] of Object.entries(GATEWAYS)) {
    app.post(`/api/${name}/checkout`, async (req, res) => {
        if (invoiceGateway() !== name) return res.status(503).json({ error: `${gw.label} not configured` });
        // filled in once the payment exists; the order id is enough to find the hold until then
        const held = await holdForPayment(req, res, gw.label, gw.orderFields);
        if (!held) return;
        const { q, orderId, hold } = held;
        // after paying, the gateway's page comes back to the site, which closes that tab
        // (the form, still open in the first tab, has seen the payment by then)
        const site = /^https?:\/\/[\w.-]+(:\d+)?$/.test(String(req.get('origin') || '')) ? req.get('origin') : '';
        try {
            const inv = await gw.mod.createInvoice({
                orderId,
                amount: q.amount,
                item: { name: q.name },
                customer: {
                    name: String(req.body.name),
                    email: String(req.body.email || '').trim(),
                    phone: String(req.body.phone || '').trim(),
                },
                returnUrl: site ? `${site}/?bayar=${encodeURIComponent(orderId)}` : '',
            });
            await gw.saveInvoice(hold.id, inv);
            res.status(201).json({ orderId, invoiceUrl: inv.invoiceUrl });
        } catch (e) {
            console.error(`${gw.label} checkout failed:`, e.message);
            await bookingStore.releaseHold(hold).catch(() => {});
            res.status(502).json({ error: 'Could not start the payment' });
        }
    });

    app.get(`/api/${name}/status/:orderId`, async (req, res) => {
        if (!gw.mod.configured()) return res.status(503).json({ error: `${gw.label} not configured` });
        try {
            const { state, booking } = await settleInvoice(gw, String(req.params.orderId).slice(0, 64));
            res.json({ state, ...(booking ? { ref: booking.ref } : {}) });
        } catch (e) {
            console.error(`${gw.label} status failed:`, e.message);
            res.json({ state: 'pending' });
        }
    });

    // the visitor went back or closed the form before paying: close that payment, then
    // free the slot (unless it was paid just now — then it's confirmed)
    app.post(`/api/${name}/release/:orderId`, async (req, res) => {
        if (!gw.mod.configured()) return res.status(503).json({ error: `${gw.label} not configured` });
        const orderId = String(req.params.orderId).slice(0, 64);
        try {
            const settled = await settleInvoice(gw, orderId);
            if (settled.state !== 'pending') return res.json({ state: settled.state });
            const booking = await gw.findByOrder(orderId);
            if (gw.invoiceOf(booking || {}) && await gw.mod.expire(gw.invoiceOf(booking))) await bookingStore.releaseHold(booking);
            res.json({ state: 'failed' });
        } catch (e) {
            console.error(`${gw.label} release failed:`, orderId, e.message);
            res.json({ state: 'pending' }); // the hold runs out on its own
        }
    });
}

// Xendit's "Invoices paid" webhook (set in its dashboard), proven by the verification
// token in its header; it retries on anything but a 2xx, so a failure answers 500
app.post('/api/xendit/notify', async (req, res) => {
    if (!xendit.configured() || !xendit.validCallback(req.get('x-callback-token'))) return res.status(403).json({ error: 'Invalid' });
    const orderId = String(req.body?.external_id || '');
    if (!orderId.startsWith('MYV-')) return res.json({ ok: true }); // not one of ours (e.g. the dashboard's test)
    try {
        await settleInvoice(GATEWAYS.xendit, orderId);
        res.json({ ok: true });
    } catch (e) {
        console.error('Xendit notification failed:', orderId, e.message);
        res.status(500).json({ error: 'Retry' });
    }
});

// Mayar's webhook (Integrasi → Webhook in its dashboard). Mayar doesn't sign it, so it
// is only a nudge: it names the payment, and whether it's paid is asked of Mayar itself
// (a forged call can't mark anything paid). Ids that aren't ours are ignored.
app.post('/api/mayar/notify', async (req, res) => {
    if (!mayar.configured()) return res.status(403).json({ error: 'Invalid' });
    try {
        for (const id of mayar.idsIn(req.body)) {
            const booking = await bookingStore.findByMayarInvoice(id);
            if (booking?.mayarOrderId) { await settleInvoice(GATEWAYS.mayar, booking.mayarOrderId); break; }
        }
        res.json({ ok: true });
    } catch (e) {
        console.error('Mayar notification failed:', e.message);
        res.status(500).json({ error: 'Retry' });
    }
});

// Admin: Google Calendar sync status (for setup verification).
app.get('/api/admin/calendar/status', verifyToken, (req, res) => {
    res.json(gcal.calendarStatus());
});

// Admin: actively test the calendar connection (creates + deletes a throwaway event).
app.get('/api/admin/calendar/test', verifyToken, async (req, res) => {
    res.json(await gcal.selfTest());
});

// Cron: periodically pull Google Calendar changes (cancel bookings whose event was
// deleted, follow moves) and sweep orphaned meetup transport blocks. Triggered by
// Vercel Cron on a schedule. Protected by CRON_SECRET when that env var is set.
app.get('/api/cron/reconcile', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (secret && req.headers.authorization !== `Bearer ${secret}`) {
        return res.status(401).json({ error: 'unauthorized' });
    }
    try {
        const changed = (await bookingStore.reconcileWithCalendar()) + ((await bookingStore.completePastSessions().catch(() => 0)) || 0);
        // (the timed emails too, as a fallback for the clock that runs /api/cron/tick)
        const sent = await notices.runChecks().catch((e) => { console.error('checks failed:', e.message); return []; });
        // the AI agent: Monday's Instagram drafts and the month's SEO check, when they're due
        const drafts = await agent.runDue().then((r) => r.made).catch((e) => { console.error('[agent] daily run failed:', e.message); return 0; });
        res.json({ ok: true, changed, sent, drafts });
    } catch (e) {
        console.error('cron reconcile failed:', e.message);
        res.status(500).json({ error: 'reconcile failed' });
    }
});

// Cron: the timed emails (server/notices.js): a reading due in 5 hours (to Mayanov), a
// Live Session tomorrow and in an hour (to the customer). Each is sent once, so this is
// meant to be called every 10 minutes by an outside clock (the Vercel plan only runs its
// own once a day). Needs CRON_SECRET, sent as "Authorization: Bearer <CRON_SECRET>".
app.get('/api/cron/tick', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'unauthorized' });
    try {
        const sent = await notices.runChecks();
        const done = await bookingStore.completePastSessions().catch((e) => { console.error('marking sessions done failed:', e.message); return 0; });
        res.json({ ok: true, sent, done });
    } catch (e) {
        console.error('cron tick failed:', e.message);
        res.status(500).json({ error: 'checks failed' });
    }
});

// Admin: the owner's Google Calendar events in a date range (for the schedule grid).
app.get('/api/admin/calendar/events', verifyToken, async (req, res) => {
    const start = String(req.query.start || '');
    const end = String(req.query.end || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
        return res.status(400).json({ error: 'Invalid start or end' });
    }
    try {
        res.json({ events: await gcal.listEvents(start, end) });
    } catch (e) {
        console.error('list calendar events failed:', e);
        res.status(500).json({ error: 'Failed to load events' });
    }
});

// Throttle the (slow) Google Calendar reconcile so it runs at most once per window
// instead of on every dashboard load / tab switch. The daily cron and the manual
// cron endpoint still run it unconditionally.
let lastReconcileAt = 0;
let lastChecksAt = 0;
const RECONCILE_THROTTLE_MS = 3 * 60 * 1000;

// New Year Reading maker: Sasa's 8 short points -> 8 full paragraphs (Cloudflare Workers AI).
// Reads and saves nothing in the database.
app.post('/api/admin/new-year-reading/write', verifyToken, async (req, res) => {
    const points = Array.isArray(req.body?.points) ? req.body.points.slice(0, 8).map((p) => String(p || '').slice(0, 1500)) : [];
    if (points.length !== 8 || points.some((p) => !p.trim())) return res.status(400).json({ error: 'All 8 parts need a point.' });
    if (!newYearWriter.isSetUp()) return res.status(503).json({ error: 'The Cloudflare key isn\u2019t set up yet (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_AI_TOKEN on Vercel).' });
    try {
        res.json({ text: await newYearWriter.writeReading(points) });
    } catch (err) {
        console.error('[new-year-reading] write failed:', err.message);
        const limit = err.status === 429 || /neuron|limit|quota/i.test(err.message);
        res.status(502).json({ error: limit ? 'Today\u2019s free writing allowance is used up. It resets at 07:00 Jakarta time.' : 'The writing didn\u2019t work this time. Try again in a minute.' });
    }
});

// AI agent (Daily work > AI agent): drafts for Instagram and SEO fixes, all waiting for Sasa.
// Nothing is posted or changed from here. The list is one document (1 read).
const agentTry = (what, run) => async (req, res) => {
    try { res.set('Cache-Control', 'no-store').json(await run(req)); }
    catch (err) {
        if (err.say) return res.status(err.code || 400).json({ error: err.say });
        console.error(`[agent] ${what} failed:`, err.message);
        const limit = err.status === 429 || /neuron|quota/i.test(err.message);
        res.status(502).json({ error: limit ? 'Today\u2019s free writing allowance is used up. It resets at 07:00 Jakarta time.' : `${what} didn\u2019t work this time. Try again in a minute.` });
    }
};
app.get('/api/admin/agent', verifyToken, agentTry('Loading the list', () => agent.list()));
app.post('/api/admin/agent/run', verifyToken, agentTry('Making the drafts', () => agent.runDue()));
app.post('/api/admin/agent/ask', verifyToken, agentTry('Making the drafts', (req) => agent.ask(req.body || {})));
app.post('/api/admin/agent/:id/again', verifyToken, agentTry('Writing it again', (req) => agent.again(String(req.params.id), req.body?.other === true)));
app.put('/api/admin/agent/:id', verifyToken, agentTry('Saving', (req) => agent.change(String(req.params.id), req.body || {})));

// Quotes & invoices (Money > Quotes & invoices): the list and the fixed bank details (1 read),
// save one (it gets its number here), remove one. The PDF itself
// is made in the browser.
app.get('/api/admin/papers', verifyToken, async (req, res) => {
    try { res.json(await paperStore.getAll()); }
    catch (e) { console.error('[papers] list failed:', e.message); res.status(500).json({ error: 'Couldn\u2019t load the papers.' }); }
});
app.post('/api/admin/papers', verifyToken, async (req, res) => {
    try { res.json({ paper: await paperStore.save(req.body || {}, req.user?.email) }); }
    catch (e) { console.error('[papers] save failed:', e.message); res.status(500).json({ error: 'Couldn\u2019t save it. Try again.' }); }
});
app.delete('/api/admin/papers/:id', verifyToken, async (req, res) => {
    try { await paperStore.remove(String(req.params.id)); res.json({ ok: true }); }
    catch (e) { console.error('[papers] remove failed:', e.message); res.status(500).json({ error: 'Couldn\u2019t remove it. Try again.' }); }
});

// Admin: list all bookings (JWT-protected, same auth as the dashboard).
// Admin: the housekeeping that used to hold up the bookings list (it took ~5 s): read back
// changes made in Google Calendar, cancel bookings left unpaid past their hour, mark
// sessions that are over as done, and send
// any timed email whose clock was missed. The dashboard calls it in the background right
// after the list has loaded, and loads the list again if anything changed.
app.post('/api/admin/sync', verifyToken, async (req, res) => {
    let changed = 0;
    if (Date.now() - lastReconcileAt > RECONCILE_THROTTLE_MS) {
        lastReconcileAt = Date.now();
        try { changed += (await bookingStore.reconcileWithCalendar()) || 0; } catch (e) { console.error('reconcile failed:', e.message); }
    }
    try { changed += (await bookingStore.expireUnpaid()) || 0; } catch (e) { console.error('expire unpaid failed:', e.message); }
    try { changed += (await bookingStore.completePastSessions()) || 0; } catch (e) { console.error('marking sessions done failed:', e.message); }
    if (Date.now() - lastChecksAt > RECONCILE_THROTTLE_MS) {
        lastChecksAt = Date.now();
        await notices.runChecks().catch((e) => console.error('checks failed:', e.message));
    }
    // how many of the day's free database reads are used (about), for the admin's warning
    const reads = process.env.FIREBASE_SERVICE_ACCOUNT ? await (await import('./readMeter.js')).readsToday() : null;
    res.json({ changed, reads, readsLimit: 50_000 });
});

// what changed since the admin's own copy (?after=its asOf): the bookings written since and
// the ids deleted since, or all of them (reset) the first time or after a big change. The
// admin keeps the bookings itself, so each screen reads a few documents instead of thousands
app.get('/api/admin/bookings/changes', verifyToken, async (req, res) => {
    try {
        const after = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(String(req.query.after || '')) ? String(req.query.after) : '';
        res.set('Cache-Control', 'no-store');
        res.json(await bookingStore.bookingChanges(after));
    } catch (e) {
        console.error('booking changes failed:', e);
        res.status(500).json({ error: 'Failed to load bookings' });
    }
});

// The old way the admin loaded bookings (all of them, on every screen and every minute):
// retired, so an admin tab still open from before (old code in the browser) can't use up the
// database's daily reads. It answers without reading anything; reloading the page fixes it.
app.get('/api/admin/bookings', verifyToken, (req, res) => {
    res.status(410).json({ error: 'The admin was updated: reload the page.' });
});

// who made an admin change (their sign-in), for the booking's change history
const adminOf = (req) => String(req.user?.email || 'admin');

// Admin: a booking's change history, oldest first: who changed what, when, from → to (by
// the booking's id or its code; it follows the booking when it's moved to another time)
app.get('/api/admin/bookings/:id/history', verifyToken, async (req, res) => {
    const key = String(req.params.id || '').slice(0, 200);
    if (!/^[A-Za-z0-9_:~.-]+$/.test(key)) return res.status(400).json({ error: 'Invalid booking' });
    try {
        const found = await bookingStore.getHistory(key);
        if (!found) return res.status(404).json({ error: 'Not found' });
        res.json(found);
    } catch (e) {
        console.error('booking history failed:', e);
        res.status(500).json({ error: 'Failed to load history' });
    }
});

// Admin: create a booking manually (e.g. orders taken over WhatsApp) so they
// show up in the schedule, customer list and revenue report.
app.post('/api/admin/bookings', verifyToken, async (req, res) => {
    const { serviceId, serviceName, date, time, durationMin, name, contact, question, amount, currency, orderDate, status, paymentStatus, linkEventId, eventDate, deposit } = req.body || {};
    if (linkEventId !== undefined && !(typeof linkEventId === 'string' && /^[A-Za-z0-9_-]{1,1024}$/.test(linkEventId) && date && time)) {
        return res.status(400).json({ error: 'Invalid calendar entry' });
    }
    if (!serviceId || !name) {
        return res.status(400).json({ error: 'Missing required fields' });
    }
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({ error: 'Invalid date' });
    }
    if (time && !/^\d{2}:\d{2}$/.test(time)) {
        return res.status(400).json({ error: 'Invalid time' });
    }
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt < 0) {
        return res.status(400).json({ error: 'Invalid amount' });
    }
    const cur = currency === 'USD' ? 'USD' : 'IDR';
    // A price token the revenue parser understands ("Rp 300000" or "$20").
    const price = cur === 'USD' ? `$${amt}` : `Rp ${Math.round(amt)}`;
    const st = ['pending', 'confirmed', 'done'].includes(status) ? status : 'confirmed';
    // The order date drives which day the revenue lands on; default to now.
    // (today's date: the real time, so orders added the same day keep the order they came in)
    const todayJkt = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const createdAt = /^\d{4}-\d{2}-\d{2}$/.test(String(orderDate || '')) && orderDate !== todayJkt
        ? `${orderDate}T12:00:00.000Z`
        : new Date().toISOString();
    const scheduled = Boolean(date && time);
    // An event (read at, not booked on the site): its day, and a DP paid ahead with the
    // rest (pelunasan) still due. The DP is its own payment, dated the day it's recorded.
    const isEvent = serviceId === 'event';
    if (eventDate !== undefined && eventDate !== '' && !(isEvent && /^\d{4}-\d{2}-\d{2}$/.test(String(eventDate)))) {
        return res.status(400).json({ error: 'Invalid event date' });
    }
    const dp = deposit === undefined || deposit === null || deposit === '' ? 0 : Number(deposit);
    if (dp && !(isEvent && Number.isFinite(dp) && dp > 0 && dp < amt && paymentStatus !== 'paid')) {
        return res.status(400).json({ error: 'Invalid DP' });
    }
    try {
        const booking = await bookingStore.createBooking({
            serviceId: String(serviceId).slice(0, 60),
            serviceName: String(serviceName || '').slice(0, 120),
            date: date || undefined,
            time: time || undefined,
            durationMin: Number.isFinite(+durationMin) ? Math.max(0, Math.min(isEvent ? 1440 : 600, Math.round(+durationMin))) : (scheduled ? 60 : 0),
            name: String(name).slice(0, 120),
            dob: '',
            contact: String(contact || '').slice(0, 160),
            question: String(question || '').slice(0, 2000),
            market: cur === 'IDR' ? 'ID' : 'Global',
            price,
            source: 'manual',
            status: st,
            paymentStatus: paymentStatus === 'paid' ? 'paid' : 'unpaid',
            createdAt,
            ...(isEvent && eventDate ? { eventDate: String(eventDate) } : {}),
            ...(dp ? { deposit: { amount: cur === 'USD' ? dp : Math.round(dp), paidAt: createdAt } } : {}),
            // Only put a manual booking on Google Calendar if it's an actual upcoming
            // session (has date + time); pure report records skip the calendar.
            skipCalendar: !scheduled,
            // a session she already has on her Google Calendar: that entry becomes the booking's
            ...(linkEventId ? { linkEventId } : {}),
        }, { by: adminOf(req) });
        res.status(201).json(booking);
    } catch (e) {
        if (e.code === 'BAD_FIELD') return res.status(400).json({ error: e.message });
        if (e.code === 'SLOT_TAKEN') return res.status(409).json({ error: 'SLOT_TAKEN' });
        if (e.code === 'LINKED') return res.status(409).json({ error: 'LINKED' });
        console.error('manual booking create failed:', e);
        res.status(500).json({ error: 'Failed to create booking' });
    }
});

// Admin: a call or meetup that ran longer than booked. The extra time is part of the same
// order: its price goes up by the extra, its name says what was added, and each extension
// is kept on it (extras), so they can still be counted. The session gets longer, here and
// on the calendar (without Google emailing the guest), unless `keepTime` (the time after it
// is booked: only the money is recorded). Paid already and the extra not paid yet: the
// order shows it as still owed (owed) until it's marked paid. Any length in its steps (a
// meetup by 30 or 45 minutes and by the hour, a call by 15 minutes; shared/prices.js
// extraLengths); the price is the one on Settings › Prices unless one is given, in the
// order's own currency.
// 'Tambahan 1 Jam 30 Menit' (always in these words, which the admin reads back)
const extraLabel = (min) => {
    const h = Math.floor(min / 60), m = min % 60;
    return `Tambahan ${[h ? `${h} Jam` : '', m ? `${m} Menit` : ''].filter(Boolean).join(' ')}`;
};
app.post('/api/admin/bookings/:id/extra', verifyToken, async (req, res) => {
    const { minutes: rawMinutes, amount: rawAmount, paid, keepTime } = req.body || {};
    try {
        const b = await bookingStore.getBooking(req.params.id);
        if (!b) return res.status(404).json({ error: 'Not found' });
        const lengths = extraLengths(b.serviceId);
        if (!lengths.length || !b.date || !b.time || b.status === 'cancelled') return res.status(400).json({ error: 'Not a session that can run longer' });
        const usd = b.currency ? b.currency === 'USD' : b.market !== 'ID';
        const minutes = Math.round(Number(rawMinutes));
        if (!lengths.includes(minutes)) return res.status(400).json({ error: 'Invalid amount of time' });
        const typed = rawAmount !== undefined && rawAmount !== null && rawAmount !== '';
        const set = typed ? Number(rawAmount) : extraPrice((await settingsStore.getPrices()).prices, b.serviceId, minutes, usd ? 'usd' : 'idr');
        const amount = set === null ? NaN : usd ? Math.round(set * 100) / 100 : Math.round(set);
        if (!Number.isFinite(amount) || amount < 0 || amount > (usd ? 100_000 : 100_000_000)) return res.status(400).json({ error: 'Invalid price' });
        let session = b;
        if (!keepTime) {
            session = await bookingStore.rescheduleBooking(b.id, {
                date: b.date, time: b.time, durationMin: (b.durationMin || 30) + minutes,
            }, { quiet: true, by: adminOf(req), action: 'extra time' });
        }
        session = await bookingStore.addExtraToOrder(session.id, { minutes, amount, label: extraLabel(minutes), paid: !!paid }, { by: adminOf(req) });
        res.status(201).json({ session });
    } catch (e) {
        if (e.code === 'BAD_FIELD') return res.status(400).json({ error: e.message });
        if (e.code === 'SLOT_TAKEN') return res.status(409).json({ error: 'SLOT_TAKEN' });
        console.error('extra time failed:', e);
        res.status(500).json({ error: 'Failed to add extra time' });
    }
});
// Admin: what an order still owed for its extra time is paid now
app.post('/api/admin/bookings/:id/extra/paid', verifyToken, async (req, res) => {
    try {
        const session = await bookingStore.payExtras(req.params.id, { by: adminOf(req) });
        if (!session) return res.status(404).json({ error: 'Not found' });
        res.json(session);
    } catch (e) {
        console.error('extra time paid failed:', e);
        res.status(500).json({ error: 'Failed to save' });
    }
});

// Admin: move a booking to a new date/time (drag-and-drop reschedule).
app.post('/api/admin/bookings/:id/reschedule', verifyToken, async (req, res) => {
    const { date, time, durationMin } = req.body || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) || !/^\d{2}:\d{2}$/.test(String(time || ''))) {
        return res.status(400).json({ error: 'Invalid date or time' });
    }
    try {
        const before = await bookingStore.getBooking(req.params.id);
        const updated = await bookingStore.rescheduleBooking(req.params.id, {
            date, time,
            durationMin: Number.isFinite(+durationMin) ? Math.max(0, Math.min(600, Math.round(+durationMin))) : undefined,
        }, { by: adminOf(req) });
        if (!updated) return res.status(404).json({ error: 'Not found' });
        // the customer hears about it (a global session with an email; once it's sent)
        if (before) await notices.notifyMoved(before, updated);
        res.json(updated);
    } catch (e) {
        if (e.code === 'BAD_FIELD') return res.status(400).json({ error: e.message });
        if (e.code === 'SLOT_TAKEN') return res.status(409).json({ error: 'SLOT_TAKEN' });
        console.error('reschedule failed:', e);
        res.status(500).json({ error: 'Failed to reschedule' });
    }
});

// Marking a global booking Paid by hand (paid on a payment link) emails the customer, but
// only for a recent booking made on the site: never for orders entered in the dashboard
// or old, cancelled or finished ones being tidied up.
function emailOnMarkPaid(b) {
    if (b.source === 'manual' || b.source === 'import' || b.holdOnly || ['cancelled', 'done'].includes(b.status)) return false;
    if (Date.now() - new Date(b.createdAt || 0).getTime() > 30 * 86400000) return false;
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
    return !b.date || b.date >= today;
}

// Admin: update a booking's payment status (unpaid | paid) — for the Sales report.
app.post('/api/admin/bookings/:id/payment', verifyToken, async (req, res) => {
    const { paymentStatus } = req.body || {};
    if (!['unpaid', 'paid'].includes(paymentStatus)) {
        return res.status(400).json({ error: 'Invalid payment status' });
    }
    try {
        const updated = await bookingStore.updatePayment(req.params.id, paymentStatus, { by: adminOf(req) });
        if (!updated) return res.status(404).json({ error: 'Not found' });
        if (paymentStatus === 'paid' && emailOnMarkPaid(updated)) await emailPaid(updated);
        res.json(updated);
    } catch (e) {
        console.error('update payment failed:', e);
        res.status(500).json({ error: 'Failed to update payment' });
    }
});

// Admin: an event's payment came in (a DP, another part, or the rest): added to what's paid
// so far. Short of the price, it's kept as the DP and the rest stays owed; reaching the
// price, the event is marked paid. Events only (Sasa, 2026-12-20).
const priceOf = (b) => {
    if (typeof b.amount === 'number' && Number.isFinite(b.amount)) return b.amount;
    if (Number(b.amountDue) > 0) return Number(b.amountDue);
    const m = String(b.price || '').replace(/\./g, '').match(/(\d+(?:,\d+)?)/);
    return m ? Number(m[1].replace(',', '.')) : 0;
};
app.post('/api/admin/bookings/:id/record-payment', verifyToken, async (req, res) => {
    const amount = Number((req.body || {}).amount);
    if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Invalid amount' });
    try {
        const b = await bookingStore.getBooking(req.params.id);
        if (!b) return res.status(404).json({ error: 'Not found' });
        if (b.serviceId !== 'event') return res.status(400).json({ error: 'EVENTS_ONLY' });
        if (b.status === 'cancelled') return res.status(409).json({ error: 'CANCELLED' });
        if (b.paymentStatus === 'paid') return res.status(409).json({ error: 'ALREADY_PAID' });
        const total = priceOf(b);
        if (!(total > 0)) return res.status(409).json({ error: 'NO_PRICE' });
        const usd = b.currency === 'USD' || b.market === 'Global';
        const before = b.deposit && b.deposit.amount > 0 ? b.deposit.amount : 0;
        const after = usd ? Math.round((before + amount) * 100) / 100 : Math.round(before + amount);
        if (after > total) return res.status(400).json({ error: 'MORE_THAN_OWED', owed: total - before });
        const updated = after >= total
            ? await bookingStore.updatePayment(b.id, 'paid', { by: adminOf(req) })
            : await bookingStore.recordPartPayment(b.id, after, { by: adminOf(req) });
        res.json(updated);
    } catch (e) {
        console.error('record payment failed:', e);
        res.status(500).json({ error: 'Failed to record the payment' });
    }
});

// Admin: the booking confirmation was sent from Mayanov's own WhatsApp (dashboard button,
// a wa.me link — an ordinary message, so nothing is charged). Only records when.
app.post('/api/admin/bookings/:id/wa-confirmed', verifyToken, async (req, res) => {
    try {
        const updated = await bookingStore.markWhatsAppConfirmed(req.params.id);
        if (!updated) return res.status(404).json({ error: 'Not found' });
        res.json(updated);
    } catch (e) {
        console.error('mark WhatsApp confirmation failed:', e);
        res.status(500).json({ error: 'Failed to save' });
    }
});

// Admin: the dashboard's "Ask to pay" opened WhatsApp with the payment details typed in;
// remember when (shown by the button)
app.post('/api/admin/bookings/:id/wa-pay-asked', verifyToken, async (req, res) => {
    try {
        const updated = await bookingStore.markWhatsAppPayAsked(req.params.id);
        if (!updated) return res.status(404).json({ error: 'Not found' });
        res.json(updated);
    } catch (e) {
        console.error('mark WhatsApp payment request failed:', e);
        res.status(500).json({ error: 'Failed to save' });
    }
});

// Admin: send a global booking's confirmation email ("your … is booked", the one a PayPal
// payment sends by itself) from the Sales screen, for one that never got it: paid by hand,
// or entered in the dashboard. Once per booking: one already emailed is left as it is.
app.post('/api/admin/bookings/:id/email-confirm', verifyToken, async (req, res) => {
    try {
        const b = await bookingStore.getBooking(req.params.id);
        if (!b) return res.status(404).json({ error: 'Not found' });
        if (b.paidEmailSentAt) return res.json(b);
        if (mailer.isIndonesian(b)) return res.status(400).json({ error: 'INDONESIA' });
        if (b.paymentStatus !== 'paid') return res.status(409).json({ error: 'NOT_PAID' });
        if (!mailer.emailOf(b.contact)) return res.status(400).json({ error: 'NO_EMAIL' });
        await bookingStore.claimOnce(`paidmail_${b.ref || b.id}`).catch(() => false); // (so the automatic one never follows)
        if (!(await mailer.sendPaid(b, paidAmount(b)))) return res.status(502).json({ error: 'NOT_SENT' });
        const st = await bookingStore.markPaidEmailSent(b.id);
        res.json({ ...b, paidEmailSentAt: st?.paidEmailSentAt || new Date().toISOString() });
    } catch (e) {
        console.error('confirmation email failed:', e);
        res.status(500).json({ error: 'Failed to send' });
    }
});

// Admin: fix a booking's details after it's saved: the customer's name, contact and date of
// birth, the service, the price, and a private note only the dashboard shows (adminNote). Only the fields sent change.
app.post('/api/admin/bookings/:id/details', verifyToken, async (req, res) => {
    const { name, contact, amount, adminNote, dob, question, serviceId, serviceName, unschedule, eventDate, time, durationMin } = req.body || {};
    const fields = {};
    // an event's day, start time and length: kept on the booking only (an event has no session
    // date, so no calendar entry and no emails come from it)
    const eventWhen = eventDate !== undefined || time !== undefined || durationMin !== undefined;
    if (eventDate !== undefined) {
        if (eventDate !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(eventDate))) return res.status(400).json({ error: 'Invalid event date' });
        fields.eventDate = String(eventDate);
    }
    if (time !== undefined) {
        if (time !== '' && !/^\d{2}:\d{2}$/.test(String(time))) return res.status(400).json({ error: 'Invalid time' });
        fields.time = String(time);
    }
    if (durationMin !== undefined) {
        const d = Number(durationMin);
        if (!Number.isFinite(d) || d < 0 || d > 1440) return res.status(400).json({ error: 'Invalid length' });
        fields.durationMin = Math.round(d);
    }
    if (dob !== undefined) {
        if (dob !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(dob))) return res.status(400).json({ error: 'Invalid date of birth' });
        fields.dob = String(dob);
    }
    if (name !== undefined) {
        if (typeof name !== 'string' || !name.trim()) return res.status(400).json({ error: 'Name is required' });
        fields.name = name.trim().slice(0, 120);
    }
    if (contact !== undefined) fields.contact = String(contact).trim().slice(0, 160);
    if (adminNote !== undefined) fields.adminNote = String(adminNote).trim().slice(0, 2000);
    if (question !== undefined) fields.question = String(question).trim().slice(0, 2000);
    // the service it is (changed in the booking's Edit): one of the services on offer, with its name
    if (serviceId !== undefined) {
        if (!OFFERED_SERVICE_IDS.includes(serviceId) || serviceId === 'event') return res.status(400).json({ error: 'Invalid service' });
        fields.serviceId = serviceId;
    }
    if (serviceName !== undefined) fields.serviceName = String(serviceName).trim().slice(0, 300);
    try {
        if (amount !== undefined) {
            const amt = Number(amount);
            if (!Number.isFinite(amt) || amt < 0) return res.status(400).json({ error: 'Invalid amount' });
            const b = await bookingStore.getBooking(req.params.id);
            if (!b) return res.status(404).json({ error: 'Not found' });
            // in the booking's own currency; the edited price replaces what was charged online
            fields.price = b.market === 'ID' ? 'Rp ' + Math.round(amt) : '$' + amt;
            fields.amountDue = null;
        }
        if (eventWhen) {
            const b = await bookingStore.getBooking(req.params.id);
            if (!b) return res.status(404).json({ error: 'Not found' });
            if (b.serviceId !== 'event' || b.date) return res.status(400).json({ error: 'Only an event’s time can be set here' });
        }
        // a session changed into a reading: its date and time go too
        const toReading = unschedule === true && fields.serviceId && !['call', 'meetup'].includes(fields.serviceId);
        if (unschedule === true && !toReading) return res.status(400).json({ error: 'Only a reading has no time' });
        const updated = toReading
            ? await bookingStore.unscheduleToReading(req.params.id, fields, { by: adminOf(req) })
            : await bookingStore.updateDetails(req.params.id, fields, { by: adminOf(req) });
        if (!updated) return res.status(404).json({ error: 'Not found' });
        res.json(updated);
    } catch (e) {
        console.error('edit booking failed:', e);
        res.status(500).json({ error: 'Failed to save' });
    }
});

// Admin: a New Year Reading's draft, saved on its booking as it's written (the reading maker
// saves a moment after typing stops). Only the newYearReading field changes; `sent: true`
// (its Mark as sent) also notes when it was sent. The photo goes on its own (new-year-photo).
app.put('/api/admin/bookings/:id/new-year-reading', verifyToken, async (req, res) => {
    const { name = '', points, texts, sent } = req.body || {};
    const eight = (a) => Array.isArray(a) && a.length === 8 && a.every((x) => typeof x === 'string' && x.length <= 4000);
    if (typeof name !== 'string' || name.length > 200) return res.status(400).json({ error: 'The name is too long' });
    if (!eight(points) || !eight(texts)) return res.status(400).json({ error: 'It needs 8 points and 8 paragraphs, each under 4000 characters' });
    try {
        const saved = await bookingStore.saveNewYearReading(req.params.id, { name, points, texts, sent: sent === true }, { by: adminOf(req) });
        if (!saved) return res.status(404).json({ error: 'Not found' });
        if (saved === 'NOT_NEWYEAR') return res.status(400).json({ error: 'Not a New Year Reading' });
        res.json({ id: saved.id, newYearReading: saved.newYearReading });
    } catch (e) {
        console.error('save New Year reading failed:', e);
        res.status(500).json({ error: 'Failed to save' });
    }
});

// Admin: a New Year Reading's cards photo, so a sent reading can be shown and downloaded
// again: a JPEG the browser has already made small, as base64 (data URL prefix optional).
// Kept in newYearPhotos/{id}, never on the booking; read only when one reading is opened.
const PHOTO_MAX = 600_000; // characters of base64 (about 450 KB of picture)
app.put('/api/admin/bookings/:id/new-year-photo', verifyToken, async (req, res) => {
    let { data } = req.body || {};
    if (typeof data !== 'string') return res.status(400).json({ error: 'No photo' });
    data = data.replace(/^data:image\/jpeg;base64,/, '');
    if (!data || data.length > PHOTO_MAX) return res.status(413).json({ error: 'The photo is too big' });
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || !data.startsWith('/9j/')) return res.status(400).json({ error: 'Not a JPEG photo' });
    try {
        const saved = await bookingStore.saveNewYearPhoto(req.params.id, data);
        if (!saved) return res.status(404).json({ error: 'Not found' });
        if (saved === 'NOT_NEWYEAR') return res.status(400).json({ error: 'Not a New Year Reading' });
        res.json(saved);
    } catch (e) {
        console.error('save New Year photo failed:', e);
        res.status(500).json({ error: 'Failed to save' });
    }
});
app.get('/api/admin/bookings/:id/new-year-photo', verifyToken, async (req, res) => {
    try {
        const photo = await bookingStore.getNewYearPhoto(req.params.id);
        res.setHeader('Cache-Control', 'no-store');
        res.json({ photo: photo ? { data: photo.data, updatedAt: photo.updatedAt } : null });
    } catch (e) {
        console.error('load New Year photo failed:', e);
        res.status(500).json({ error: 'Failed to load' });
    }
});
app.delete('/api/admin/bookings/:id/new-year-photo', verifyToken, async (req, res) => {
    try {
        await bookingStore.deleteNewYearPhoto(req.params.id);
        res.json({ ok: true });
    } catch (e) {
        console.error('delete New Year photo failed:', e);
        res.status(500).json({ error: 'Failed to delete' });
    }
});

// Admin: update a booking's status (pending | confirmed | cancelled | done).
// Admin: a chat bundle's questions (Orders and the booking popup): answered one, they asked
// the next, or undo the last answer
app.post('/api/admin/bookings/:id/questions', verifyToken, async (req, res) => {
    const { action } = req.body || {};
    try {
        const updated = await bookingStore.updateQuestions(req.params.id, action, { by: adminOf(req) });
        if (!updated) return res.status(404).json({ error: 'Not found' });
        res.json(updated);
    } catch (e) {
        if (e.code === 'BAD_FIELD') return res.status(400).json({ error: e.message });
        console.error('update questions failed:', e);
        res.status(500).json({ error: 'Failed to save' });
    }
});

app.post('/api/admin/bookings/:id/status', verifyToken, async (req, res) => {
    const { status } = req.body || {};
    if (!STATUSES.includes(status)) {
        return res.status(400).json({ error: 'Invalid status' });
    }
    try {
        const before = status === 'cancelled' ? await bookingStore.getBooking(req.params.id) : null;
        const updated = await bookingStore.updateStatus(req.params.id, status, { by: adminOf(req) });
        if (!updated) return res.status(404).json({ error: 'Not found' });
        if (before && before.status !== 'cancelled') await notices.notifyCancelled(before);
        res.json(updated);
    } catch (e) {
        // bringing back a cancelled session whose time someone else has since booked
        if (e.code === 'BAD_FIELD') return res.status(400).json({ error: e.message });
        if (e.code === 'SLOT_TAKEN') return res.status(409).json({ error: 'SLOT_TAKEN' });
        console.error('update status failed:', e);
        res.status(500).json({ error: 'Failed to update status' });
    }
});

// Admin: Backup (the dashboard's Backup page). One file with everything to put the site
// back if it ever had to be (bookings with the tracker's, their history, events, settings,
// the admins' names and emails: never a password, its hash or a key), and the bookings
// alone as a spreadsheet. Downloading the backup notes when and by whom, for the page and
// the bell's two-week reminder. Nothing here changes a booking.
app.get('/api/admin/backup/status', verifyToken, async (req, res) => {
    try {
        const last = await settingsStore.getLastBackup();
        if (req.query.counts !== '1') return res.json({ last });
        const [c, events, admins] = await Promise.all([bookingStore.counts(), eventStore.listEvents(), userStore.listUserDetails()]);
        res.json({ last, counts: { ...c, events: events.length, admins: admins.length } });
    } catch (e) {
        console.error('backup status failed:', e);
        res.status(500).json({ error: 'Failed to load' });
    }
});
const jakartaDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
app.get('/api/admin/backup', verifyToken, async (req, res) => {
    try {
        const [bookings, history, events, settings, admins, papers, agentItems] = await Promise.all([
            bookingStore.getAllBookings(), bookingStore.getAllHistory(), eventStore.listEvents(),
            settingsStore.getAll(), userStore.listUserDetails(), paperStore.getAll().then((p) => p.papers), agent.list().then((a) => a.items),
        ]);
        const { lastBackup: _l, ...keep } = settings || {};
        const file = {
            kind: 'mayanov-backup', version: 1, exportedAt: new Date().toISOString(), by: adminOf(req),
            counts: { bookings: bookings.length, history: history.length, events: events.length, admins: admins.length, papers: papers.length },
            bookings, history, events, settings: keep, papers, agent: agentItems,
            admins: admins.map((a) => ({ email: a.email, name: a.name || '', since: a.since || null })),
        };
        await settingsStore.setLastBackup(adminOf(req));
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="mayanov-backup-${jakartaDay()}.json"`);
        res.setHeader('Cache-Control', 'no-store');
        res.send(JSON.stringify(file, null, 1));
    } catch (e) {
        console.error('backup failed:', e);
        res.status(500).json({ error: 'Backup failed' });
    }
});
// the bookings, one row each, for Google Sheets (a plain number for the amount, so it adds up)
const csvCell = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    // (a leading = + - @ would be read as a formula by a spreadsheet)
    const safe = /^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const STATUS_WORD = { pending: 'Waiting', awaiting_payment: 'Waiting for payment', confirmed: 'Confirmed', done: 'Done', cancelled: 'Cancelled' };
app.get('/api/admin/backup/bookings.csv', verifyToken, async (req, res) => {
    try {
        const rows = await bookingStore.getAllBookings();
        const head = ['Ref', 'Booked on', 'Session date', 'Time', 'Name', 'Contact', 'Service', 'Market', 'Amount', 'Currency', 'Payment', 'Status', 'Came in by', 'Note'];
        const day = (iso) => (iso ? String(iso).slice(0, 10) : '');
        const lines = rows.map((b) => {
            const m = moneyFrom(b);
            return [
                b.ref || '', day(b.createdAt), b.date || '', b.time || '', b.name || '', b.contact || b.email || '',
                b.serviceName || b.serviceId || '', b.market || '', m ? m.amount : '', m ? m.currency : '',
                b.paymentStatus === 'paid' ? 'Paid' : 'Not paid', STATUS_WORD[b.status] || b.status || '',
                b.source === 'import' ? 'Old tracker' : b.source === 'manual' ? 'Added by hand' : 'Website',
                String(b.question || '').replace(/\s+/g, ' ').slice(0, 500),
            ].map(csvCell).join(',');
        });
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="mayanov-bookings-${jakartaDay()}.csv"`);
        res.setHeader('Cache-Control', 'no-store');
        res.send('﻿' + [head.join(','), ...lines].join('\r\n'));
    } catch (e) {
        console.error('bookings csv failed:', e);
        res.status(500).json({ error: 'Download failed' });
    }
});

// Start Server (Only locally, Vercel handles this automatically)
if (process.env.NODE_ENV !== 'production') {
    app.listen(PORT, () => {
        console.log(`----------------------------------------------------------`);
        console.log(`🚀 Admin Backend Server running on http://localhost:${PORT}`);
        console.log(`----------------------------------------------------------`);
    });
}

export default app;
