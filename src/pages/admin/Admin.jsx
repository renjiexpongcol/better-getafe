import MediaFolderPicker, { MediaFolderBrowser } from '../../components/MediaFolderBrowser'
import { uploadMediaFile } from '../../services/mediaUpload'
import ModalDialog from '../../components/ModalDialog'
import AdminToast from '../../components/AdminToast'
import ConfirmationDialog from '../../components/ConfirmationDialog'
import { PageHeader, Button, Field, ErrorState, Alert, EmptyState } from '../../components/ui/Primitives'
import { requestJson, apiFetch } from '../../services/apiTransport.js';
const AdminPublicContent = lazy(() => import('../../components/AdminPublicContent'));
const AdminDepartments = lazy(() => import('../../components/AdminDepartments'));
const AdminEservices = lazy(() => import('../../components/AdminEservices'));
const AdminDestinations = lazy(() => import('../../components/AdminDestinations'));
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, Navigate, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
const Settings = lazy(() => import('../../components/AdminSettings'));
const AdminPrivacyRequests = lazy(() => import('../../components/AdminPrivacyRequests'));
const AdminErrorLogs = lazy(() => import('../../components/AdminErrorLogs'));
const AdminIntegrations = lazy(() => import('../../components/AdminIntegrations'));
const AdminMunicipalData = lazy(() => import('../../components/AdminMunicipalData'));
const AdminEmergencyManagement = lazy(() => import('../../components/AdminEmergencyManagement'));
const AdminCalendarManagement = lazy(() => import('../../components/AdminCalendarManagement'));
const AdminAiManagement = lazy(() => import('../../components/AdminAiManagement'));
const AiContentStudio = lazy(() => import('../../components/AiContentStudio'));
const SearchManagement = lazy(() => import('../../components/SearchManagement'));
const AdminNewsletter = lazy(() => import('../../components/AdminNewsletter'));
const AdminAccessManagement = lazy(() => import('../../components/AdminAccessManagement'));
const AdminLiveStreaming = lazy(() => import('../../components/AdminLiveStreaming'));
const AdminDeveloperFeedback = lazy(() => import('../../components/AdminDeveloperFeedback'));
import PasswordChangeModal from "../../components/PasswordChangeModal";
import AuthenticatorSettings from "../../components/AuthenticatorSettings";
import AdminSectionTabs from "../../components/AdminSectionTabs";
import DatabaseUpdateNotice from "../../components/DatabaseUpdateNotice";
import "../../citizen.css";
import ArticleMediaField from "../../components/ArticleMediaField.jsx";
import "./AdminDashboard.css";
import { LayoutDashboard, Newspaper, Tags, Images, Users, MapPin, Settings as SettingsIcon, ShieldCheck, LogOut, Menu, X, ChevronDown, ChevronRight, UserRound, ArrowRight, Plus, Search, FileText, Camera, MoreVertical, GripVertical, ExternalLink, ArrowUp, ArrowDown, ChevronsUp, ChevronsDown, ImageOff, Check, Copy, Download, Eye, RotateCcw, Info, AlertTriangle, ClipboardList, BarChart3, Clock3, RefreshCw, Sparkles, FolderOpen, CalendarDays, Radio } from "lucide-react";
import { hasModulePermission, resolveModule } from "../../applicationModuleRegistry";
import { getProtectedRouteState } from '../../routeConfig';
import { roleLabels } from '../../components/roleLabels';
import { ModuleAccessDeniedPage, ModuleNotFoundPage } from "../../components/RouteStatusPages";
import StableAvatar from "../../components/StableAvatar";
import SecureAdminAvatar from "../../components/SecureAdminAvatar";
import { invalidateCachedPrefix } from "../../services/requestCache";
import { adminLocation, adminNavigationFor, adminSectionOf, ADMIN_MODULE_PATHS, getAdminActiveModule, ROUTES } from "../../routeRegistry";
import { normalizePublicError } from "../../services/publicError";
import { routeRequest } from '../../services/routeRequests';
import { hasPermission, privilegedRoles } from '@getafe/auth-client';
import { area as geojsonArea } from '@turf/area';
import { booleanContains } from '@turf/boolean-contains';
import { booleanOverlap } from '@turf/boolean-overlap';
import { booleanValid } from '@turf/boolean-valid';
import { booleanWithin } from '@turf/boolean-within';
import { kinks } from '@turf/kinks';
const ImageLightbox = lazy(() => import('../../components/ImageLightbox'));
const BarangayDirectoryMap = lazy(() => import('../../components/BarangayDirectoryMap.jsx'));
const RichContentEditor = lazy(() => import('../../components/news/RichContentEditor.jsx'));
const GeoCoordinatePicker = lazy(() => import('../../components/GeoCoordinatePicker.jsx'));
const normalizeAdminTab = value => value === 'system-settings' ? 'settings' : value;
const normalizeGeoName = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const geoCodeForBarangay = item => String(item?.psgcCode || item?.researchData?.psgcData?.psgcCode || '').trim().padStart(10, '0');
function validateGeoGeometry(geometry) {
  if (!geometry || !['Polygon', 'MultiPolygon'].includes(geometry.type) || !Array.isArray(geometry.coordinates)) return false;
  let positionCount = 0;
  const positionDepth = geometry.type === 'Polygon' ? 2 : 3;
  const validPosition = position => Array.isArray(position) && position.length >= 2 && position.length <= 3 && position.every(Number.isFinite) && position[0] >= -180 && position[0] <= 180 && position[1] >= -90 && position[1] <= 90;
  const visit = (node, depth = 0) => {
    if (!Array.isArray(node)) return false;
    if (depth === positionDepth) {
      if (!validPosition(node)) return false;
      positionCount += 1;
      return true;
    }
    if (!node.length || depth >= positionDepth) return false;
    if (depth === positionDepth - 1) {
      const first = node[0], last = node.at(-1);
      if (node.length < 4 || !node.every(validPosition) || first[0] !== last[0] || first[1] !== last[1]) return false;
      return node.every(position => visit(position, depth + 1));
    }
    return node.every(child => visit(child, depth + 1));
  };
  if (!visit(geometry.coordinates) || positionCount > 2000) return false;
  try { return booleanValid(geometry) && kinks({ type: 'Feature', properties: {}, geometry }).features.length === 0; }
  catch { return false; }
}
function inspectShapefileZip(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const min = Math.max(0, bytes.length - 65557);
  let end = -1;
  for (let offset = bytes.length - 22; offset >= min; offset--) if (view.getUint32(offset, true) === 0x06054b50) { end = offset; break; }
  if (end < 0) throw new Error('The ZIP archive is damaged or uses an unsupported ZIP format.');
  if (view.getUint16(end + 4, true) || view.getUint16(end + 6, true)) throw new Error('Multi-disk ZIP archives are not supported.');
  const entries = view.getUint16(end + 10, true), centralSize = view.getUint32(end + 12, true), centralOffset = view.getUint32(end + 16, true);
  if (!entries || entries > 100 || centralOffset + centralSize > end || entries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) throw new Error('The ZIP archive has too many files or uses unsupported ZIP64 features.');
  const decoder = new globalThis.TextDecoder();
  const fileNames = [];
  let cursor = centralOffset, totalExpanded = 0;
  for (let index = 0; index < entries; index++) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) throw new Error('The ZIP archive file index is invalid.');
    const flags = view.getUint16(cursor + 8, true), compression = view.getUint16(cursor + 10, true), compressed = view.getUint32(cursor + 20, true);
    const expanded = view.getUint32(cursor + 24, true), nameLength = view.getUint16(cursor + 28, true), extraLength = view.getUint16(cursor + 30, true), commentLength = view.getUint16(cursor + 32, true);
    const next = cursor + 46 + nameLength + extraLength + commentLength;
    if (flags & 1 || ![0, 8].includes(compression) || next > centralOffset + centralSize || expanded === 0xffffffff || expanded > 48 * 1024 * 1024 || expanded > Math.max(1024 * 1024, compressed * 250)) throw new Error('Encrypted, oversized, or unsupported compressed ZIP entries are not accepted.');
    const path = decoder.decode(bytes.slice(cursor + 46, cursor + 46 + nameLength)).replace(/\\/g, '/');
    if (path.startsWith('/') || path.split('/').includes('..')) throw new Error('The ZIP archive contains an unsafe file path.');
    if (!path.endsWith('/')) { fileNames.push(path); totalExpanded += expanded; }
    cursor = next;
  }
  if (totalExpanded > 64 * 1024 * 1024) throw new Error('The extracted Shapefile archive must be 64 MB or smaller.');
  const shapes = fileNames.filter(name => /\.shp$/i.test(name));
  if (!shapes.length) throw new Error('The ZIP archive does not contain a Shapefile (.shp).');
  for (const shape of shapes) {
    const base = shape.replace(/\.shp$/i, '').toLowerCase();
    if (!fileNames.some(name => name.replace(/\.(?:prj)$/i, '').toLowerCase() === base && /\.prj$/i.test(name))) throw new Error(`Add a matching .prj projection file for ${shape} so coordinates can be normalized safely.`);
  }
}
async function readBarangayGeoJson(file, records) {
  if (file.size > (file.name.toLowerCase().endsWith('.zip') ? 20 : 6) * 1024 * 1024) throw new Error('Choose a geographic file smaller than the upload limit (20 MB for ZIP, 6 MB otherwise).');
  const extension = file.name.split('.').pop().toLowerCase();
  let data;
  let sourceCrs = 'WGS 84 (EPSG:4326)';
  if (extension === 'kml') {
    const xml = new DOMParser().parseFromString(file.content, 'application/xml');
    if (xml.querySelector('parsererror') || !xml.documentElement?.localName?.toLowerCase().includes('kml')) throw new Error('This KML file is not valid XML/KML.');
    const { kml: convertKml } = await import('@tmcw/togeojson');
    data = convertKml(xml);
  } else if (extension === 'zip') {
    if (!(file.buffer instanceof ArrayBuffer)) throw new Error('Could not read the Shapefile ZIP archive.');
    inspectShapefileZip(file.buffer);
    const parseShapefile = (await import('shpjs')).default;
    const converted = await parseShapefile(file.buffer);
    const collections = Array.isArray(converted) ? converted : [converted];
    data = { type: 'FeatureCollection', features: collections.flatMap(collection => collection?.features || []) };
    sourceCrs = 'Shapefile projection normalized to WGS 84 (EPSG:4326)';
  } else if (extension === 'json' || extension === 'geojson') data = JSON.parse(file.content);
  else throw new Error('Choose GeoJSON (.geojson or .json), KML (.kml), or a zipped Shapefile (.zip).');
  const crsName = String(data?.crs?.properties?.name || '');
  if (crsName && !/(?:EPSG[^0-9]*4326|CRS84)/i.test(crsName)) throw new Error('Use GeoJSON coordinates in WGS84 (EPSG:4326 / CRS84).');
  let features = data?.type === 'FeatureCollection' ? data.features : data?.type === 'Feature' ? [data] : null;
  if (!Array.isArray(features) || !features.length || features.length > 200) throw new Error('Choose a geographic file with up to 200 features.');
  features = features.flatMap(feature => {
    if (feature?.geometry?.type !== 'GeometryCollection') return [feature];
    const members = feature.geometry.geometries || [];
    const polygons = members.filter(geometry => geometry?.type === 'Polygon' || geometry?.type === 'MultiPolygon');
    if (!polygons.length) return [feature];
    const coordinates = polygons.flatMap(geometry => geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates);
    return [{ ...feature, properties: { ...(feature.properties || {}), ...(members.length > polygons.length ? { __importWarning: 'Non-polygon components in this placemark were excluded from boundary geometry.' } : {}) }, geometry: coordinates.length === 1 ? { type: 'Polygon', coordinates: coordinates[0] } : { type: 'MultiPolygon', coordinates } }];
  });
  if (features.length > 200) throw new Error('The converted geographic file contains more than 200 polygon features.');
  const countPositions = value => Array.isArray(value) && typeof value[0] === 'number' ? 1 : Array.isArray(value) ? value.reduce((sum, child) => sum + countPositions(child), 0) : 0;
  const importVertexCount = features.reduce((sum, item) => sum + countPositions(item?.geometry?.coordinates), 0);
  if (importVertexCount > 80000) throw new Error('This import contains too many coordinates to validate safely. Split the boundary dataset into smaller files.');
  const groupBy = (keyFor) => {
    const grouped = new Map();
    for (const record of records) { const key = keyFor(record); if (key) grouped.set(key, [...(grouped.get(key) || []), record]); }
    return grouped;
  };
  const byCode = groupBy(geoCodeForBarangay);
  const byName = groupBy(item => normalizeGeoName(item.name));
  const used = new Set();
  const seenGeometry = new Set();
  const parsed = features.map((feature, index) => {
    const properties = feature?.properties && typeof feature.properties === 'object' ? feature.properties : {};
    const municipalityCode = String(properties.municity_psgc || properties.municipality_psgc || '').trim();
    const name = String(properties.name || properties.barangay || properties.barangay_name || properties.brgy_name || '').trim();
    const code = String(properties.psgc || properties.psgcCode || properties.PSGC || properties.code || '').trim().padStart(10, '0');
    if (!validateGeoGeometry(feature?.geometry)) return { feature, matched: null, name: name || `Feature ${index + 1}`, code, invalid: true, issue: 'Invalid polygon, out-of-range coordinates, or a self-intersecting boundary.' };
    if (municipalityCode && municipalityCode !== '0701226000' && municipalityCode !== '071226000') return { feature, matched: null, name: name || `Feature ${index + 1}`, code, invalid: true, issue: `This feature belongs to municipality PSGC ${municipalityCode}.` };
    const geometryKey = JSON.stringify(feature.geometry);
    if (seenGeometry.has(geometryKey)) return { feature, matched: null, name: name || `Feature ${index + 1}`, code, duplicate: true, duplicateGeometry: true, issue: 'This geometry duplicates another feature in the import.' };
    seenGeometry.add(geometryKey);
    const codeCandidates = code ? byCode.get(code) || [] : [];
    const nameCandidates = name ? byName.get(normalizeGeoName(name)) || [] : [];
    const candidates = codeCandidates.length ? codeCandidates : nameCandidates;
    const matched = candidates.length === 1 ? candidates[0] : null;
    const matchedKey = matched && String(matched.id || matched.slug || matched.name);
    const duplicate = Boolean(matchedKey && used.has(matchedKey));
    if (matchedKey && !duplicate) used.add(matchedKey);
    return { feature, matched: duplicate ? null : matched, candidates: candidates.length > 1 ? candidates : [], name: name || `Feature ${index + 1}`, code, ambiguous: candidates.length > 1, duplicate, issue: duplicate ? 'A boundary already matched this barangay. Choose a different barangay or leave this feature unmatched.' : '' };
  });
  for (const entry of parsed) if (!entry.invalid && !entry.duplicateGeometry) {
    try { entry.areaSqm = Math.round(geojsonArea(entry.feature.geometry)); }
    catch { entry.areaSqm = null; }
  }
  const matchedCount = parsed.filter(item => item.matched).length;
  const unmatchedCount = parsed.filter(item => !item.invalid && !item.matched).length;
  const validFeatures = parsed.filter(item => !item.invalid && !item.duplicateGeometry);
  const polygonGeometry = input => {
    try {
      const value = typeof input === 'string' ? JSON.parse(input) : input;
      if (value?.type === 'Feature') return value.geometry;
      if (value?.type === 'FeatureCollection') {
        const polygons = (value.features || []).map(feature => feature?.geometry).filter(geometry => ['Polygon','MultiPolygon'].includes(geometry?.type));
        if (!polygons.length) return null;
        const coordinates = polygons.flatMap(geometry => geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates);
        return coordinates.length === 1 ? { type: 'Polygon', coordinates: coordinates[0] } : { type: 'MultiPolygon', coordinates };
      }
      return value;
    } catch { return null; }
  };
  const bounds = geometry => { let west=180,south=90,east=-180,north=-90; const walk=node=>{if(Array.isArray(node)&&typeof node[0]==='number'){west=Math.min(west,node[0]);south=Math.min(south,node[1]);east=Math.max(east,node[0]);north=Math.max(north,node[1]);}else if(Array.isArray(node))node.forEach(walk)};walk(geometry.coordinates);return [west,south,east,north] };
  const boxesOverlap = (a,b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const intersectsArea = (a,b) => booleanOverlap(a,b) || booleanContains(a,b) || booleanWithin(a,b);
  let spatialChecks = 0;
  const overlapWarnings = [];
  for (let i = 0; i < validFeatures.length; i++) {
    const entry = validFeatures[i];
    entry.overlaps = [];
    const proposed = entry.feature.geometry;
    for (let j = i + 1; j < validFeatures.length; j++) {
      const other = validFeatures[j];
      if (!boxesOverlap(bounds(proposed), bounds(other.feature.geometry))) continue;
      if (++spatialChecks > 10000) break;
      try { if (intersectsArea(proposed, other.feature.geometry)) { entry.overlaps.push(other.name); other.overlaps = [...(other.overlaps || []), entry.name]; } } catch { entry.overlapCheckFailed = true; }
    }
    for (const record of records) {
      if (entry.matched && String(entry.matched.id) === String(record.id)) continue;
      const published = polygonGeometry(record.researchData?.geographic?.boundaryGeoJson);
      if (!published || record.researchData?.geographic?.status !== 'verified') continue;
      if (!boxesOverlap(bounds(proposed), bounds(published))) continue;
      if (++spatialChecks > 10000) break;
      try { if (intersectsArea(proposed, published)) entry.overlaps.push(record.name); } catch { entry.overlapCheckFailed = true; }
    }
    if (entry.overlaps.length) overlapWarnings.push({ featureIndex: parsed.indexOf(entry), featureName: entry.name, overlaps: [...new Set(entry.overlaps)] });
  }
  const spatialCheckLimited = spatialChecks > 10000;
  return { fileName: file.name, sourceCrs, features: parsed, matchedCount, unmatchedCount, invalidCount: parsed.filter(item => item.invalid).length, duplicateCount: parsed.filter(item => item.duplicate).length, overlapWarnings, spatialCheckLimited };
}
async function readBoundaryFile(file) {
  const payload = { name: file.name, size: file.size };
  if (file.name.toLowerCase().endsWith('.zip')) payload.buffer = await file.arrayBuffer();
  else payload.content = await file.text();
  return payload;
}
const toIsoDateTime = value => value ? new Date(value).toISOString() : value;
const accessActivityLabel = value => String(value || 'Activity').toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());
const accessActivityDate = value => { const date = new Date(value); return Number.isNaN(date.getTime()) ? 'Time unavailable' : date.toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }); };
const toLocalDateTimeInput = value => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const navigationIcons = { 'service-catalog': FileText, search: Search, 'developer-feedback': ClipboardList, departments: Users, discover: MapPin, dashboard: LayoutDashboard, news: Newspaper, categories: Tags, media: Images, officials: Users, barangays: MapPin, 'municipal-data': MapPin, calendar: CalendarDays, streaming: Radio, settings: SettingsIcon, ai: Sparkles, errors: AlertTriangle, privacy: ShieldCheck, users: Users, groups: Users, permissions: ShieldCheck, policies: ShieldCheck, audit: FileText, access: ShieldCheck };
// Matches the server's slug rules, with accented letters kept readable.
const slugFromTitle = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const manilaDay = value => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date) : '';
};
const blank = {
  title: "",
  slug: "",
  excerpt: "",
  content: "",
  category_id: "",
  content_origin: "human",
  status: "draft",
  content_type: "news",
  event_start_at: "",
  event_end_at: "",
  event_location: "",
  event_performer: "",
  event_price: "",
  show_in_news: true,
  show_in_upcoming: false,
  show_in_events: false,
  show_on_homepage: true,
  send_to_newsletter: true,
  is_important: false,
  published_at: "",
  ai_generation_id: "",
  featured_image: "",
  featured_video: "",
  gallery_images: [],
};
const articleMediaMarkup = item => {
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(item?.id || '')) throw new Error('The uploaded file could not be linked to the article.');
  const id = item.id;
  const type = item.content_type || '';
  const name = String(item.original_filename || 'Attached file').replace(/[\r\n]/g, ' ').slice(0, 180);
  const escapeAttribute = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const safeName = escapeAttribute(name);
  const rawUrl = item.preview_url || item.url;
  if (!rawUrl) throw new Error('This media file has no preview URL. Try selecting it again.');
  let parsedUrl;
  try { parsedUrl = new URL(rawUrl, window.location.origin); } catch { throw new Error('The media preview URL is invalid.'); }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) throw new Error('The media preview URL is not secure.');
  const safeUrl = escapeAttribute(parsedUrl.origin === window.location.origin ? `${parsedUrl.pathname}${parsedUrl.search}` : parsedUrl.href);
  if (type.startsWith('image/')) return `<img src="${safeUrl}" data-news-media="${id}" alt="${safeName}" />`;
  if (type.startsWith('video/')) return `<video src="${safeUrl}" controls preload="metadata" data-news-media="${id}"></video>`;
  if (type.startsWith('audio/')) return `<audio src="${safeUrl}" controls controlslist="nodownload" preload="metadata" data-news-media="${id}"></audio>`;
  const label = type === 'application/pdf' ? `${safeName} (PDF)` : `Download ${safeName}`;
  return `<a href="${safeUrl}" data-news-media="${id}" title="${safeName}">${label}</a>`;
};
const api = (url, _token, options = {}) => (!options.method || options.method === 'GET') ? routeRequest(url, { scope: 'cms', ...options }) : requestJson(url, options);
const putFile = (url, file, onProgress) => {
  const request = new XMLHttpRequest();
  const promise = new Promise((resolve, reject) => {
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", file.type);
    if (new URL(url, window.location.origin).hostname.endsWith('.blob.core.windows.net')) request.setRequestHeader('x-ms-blob-type', 'BlockBlob');
    if (url.startsWith("/api/media/upload-proxy")) request.setRequestHeader("X-Requested-With", "GetafeCitizenPortal");
    request.upload.onprogress = (e) => {
      if (e.lengthComputable)
        onProgress(Math.round((e.loaded / e.total) * 100));
    };
    request.onload = () =>
      request.status >= 200 && request.status < 300
        ? resolve()
        : reject(new Error("Direct media upload failed"));
    request.onerror = () => reject(new Error("Direct media upload failed"));
    request.onabort = () =>
      reject(new DOMException("Upload cancelled", "AbortError"));
    request.send(file);
  });
  return { promise, cancel: () => request.abort() };
};
const checksumFile = async (file) => {
  if (!window.crypto?.subtle) return '';
  const digest = await window.crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};
const editorDraftPayload = ({ featured_image_preview: _imagePreview, featured_video_preview: _videoPreview, featured_image_type: _imageType, featured_media_type: _mediaType, featured_video_type: _videoType, featured_media_id: _mediaId, featured_video_media_id: _videoId, ...value }) => ({
  ...value,
  gallery_images: (value.gallery_images || []).map(({ preview, url, thumbnail_url, ...image }) => image),
  published_at: toIsoDateTime(value.published_at),
  event_start_at: toIsoDateTime(value.event_start_at),
  event_end_at: toIsoDateTime(value.event_end_at),
});
// An empty rich-text box still holds "<p></p>", which is not worth a draft.
const hasRichContent = value => /<(?:img|audio|video|iframe|a)\b/i.test(String(value || ''))
  || Boolean(String(value || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ').trim());
const hasDraftContent = (value) => Boolean(
  value.title?.trim() || value.excerpt?.trim() || hasRichContent(value.content) || value.featured_image || value.featured_video || value.gallery_images?.length,
);
const formatFileSize = (bytes) => {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
};
const formatMediaType = (value) => {
  const type = String(value || '').split('/').pop();
  return type ? type.toUpperCase() : 'IMAGE';
};
async function compactAvatar(file) {
  if (typeof createImageBitmap !== 'function') return file;
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { return file; }
  try {
    const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= 180 * 1024) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.82));
    return blob ? new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.webp`, { type: 'image/webp', lastModified: Date.now() }) : file;
  } finally { bitmap.close?.(); }
}
export default function Admin() {
  const { user, loading: authLoading, logout, refreshUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const routeState = adminLocation(location.pathname);
  const activeAdminModule = getAdminActiveModule(location);
  const requestedModule = routeState?.module || null;
  const tab = normalizeAdminTab(requestedModule || 'dashboard');
  const requestedModuleAccess = resolveModule('admin', requestedModule === 'settings' ? 'system-settings' : requestedModule);
  const can = permission => hasPermission(user, permission);
  const readOnlyTester = user?.role === 'qa_tester';
  const routeAuthorized = hasModulePermission(requestedModuleAccess, user);
  const canViewAccess = hasPermission(user, 'users.view');
  const token = true;
  const accountMenuRef = useRef(null);
  const mediaTriggerRef = useRef(null);
  const navigationRef = useRef(null), mainRef = useRef(null), navigationTriggerRef = useRef(null);
  const accountButtonRef = useRef(null);
  const avatarInputRef = useRef(null);
  const changePasswordButtonRef = useRef(null);
  const mediaDeleteTriggerRef = useRef(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [avatarError, setAvatarError] = useState('');
  const avatarInitials = (user.name || 'Admin').split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  useEffect(() => { setAvatarBroken(false); }, [user.avatar_url]);
  const uploadAvatar = async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setAvatarError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setAvatarError('Choose a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setAvatarError('The image must be 5 MB or smaller.');
      return;
    }
    setAvatarBusy(true);
    try {
      const compactFile = await compactAvatar(file);
      const response = await apiFetch('/api/account/avatar', { method: 'POST', credentials: 'include', headers: { 'Content-Type': compactFile.type, 'X-Requested-With': 'GetafeCitizenPortal' }, body: compactFile });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(normalizePublicError({ status: response.status, body }, 'form').message);
      await refreshUser();
      setNotice('Profile image updated.');
    } catch (error) {
      setAvatarError(error.message);
    } finally {
      setAvatarBusy(false);
    }
  };
  useEffect(() => {
    const dismiss = event => { if (!accountMenuRef.current?.contains(event.target)) setProfileMenuOpen(false); };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, []);
  const [articles, setArticles] = useState([]),
    [newsLoading, setNewsLoading] = useState(false),
    [newsError, setNewsError] = useState(''),
    [newsReloadRevision, setNewsReloadRevision] = useState(0),
    [accessActivity, setAccessActivity] = useState([]),
    [accessActivityLoading, setAccessActivityLoading] = useState(false),
    [accessActivityError, setAccessActivityError] = useState(''),
    [accessActivityRevision, setAccessActivityRevision] = useState(0),
    [articleCounts, setArticleCounts] = useState({ published: 0, draft: 0 }),
    [newsPagination, setNewsPagination] = useState({ page: 1, pages: 1, total: 0 }),
    [newsPage, setNewsPage] = useState(1),
    [newsFilters, setNewsFilters] = useState({}),
    [categories, setCategories] = useState([]),
    [categoryLoad, setCategoryLoad] = useState({ loading: false, error: '' }),
    [officials, setOfficials] = useState(null),
    [barangayRecords, setBarangayRecords] = useState(null),
    [form, setForm] = useState(blank),
    [editing, setEditing] = useState(null),
    [saving, setSaving] = useState(false),
    [autosaveState, setAutosaveState] = useState(''),
    [notice, setNoticeState] = useState(null),
    [media, setMedia] = useState([]),
    [settings, setSettings] = useState(null),
    [settingsLoading, setSettingsLoading] = useState(false),
    [settingsError, setSettingsError] = useState(''),
    [settingsAttempt, setSettingsAttempt] = useState(0),
    [confirmDialog, setConfirmDialog] = useState(null),
     [selectedArticles, setSelectedArticles] = useState([]),
     [selectedMedia, setSelectedMedia] = useState([]),
     [mediaDetails, setMediaDetails] = useState(null),
     [adminSearch, setAdminSearch] = useState(""),
    [profileMenuOpen, setProfileMenuOpen] = useState(false),
    [mobileSidebarOpen, setMobileSidebarOpen] = useState(false),
    [newsMediaUpload, setNewsMediaUpload] = useState(''),
    [newsMediaError, setNewsMediaError] = useState(''),
    [galleryLibraryOpen, setGalleryLibraryOpen] = useState(false),
    [contentLibraryOpen, setContentLibraryOpen] = useState(false),
    [featuredPickerOpen, setFeaturedPickerOpen] = useState(false),
    [featuredVideoPickerOpen, setFeaturedVideoPickerOpen] = useState(false),
    [mediaFolderRevision, setMediaFolderRevision] = useState(0),
    [galleryMenuOpen, setGalleryMenuOpen] = useState(null),
    [galleryPreviewIndex, setGalleryPreviewIndex] = useState(null),
    [draggedGalleryIndex, setDraggedGalleryIndex] = useState(null),
     [brokenGalleryImages, setBrokenGalleryImages] = useState({});
  const newsContentRef = useRef(null);
  useEffect(() => {
    const onEscape = event => { if (event.key === 'Escape') { setMobileSidebarOpen(false); setProfileMenuOpen(false); if (accountMenuRef.current?.contains(document.activeElement)) accountButtonRef.current?.focus(); } };
    window.addEventListener('keydown', onEscape);
    return () => { window.removeEventListener('keydown', onEscape); };
  }, []);
  useEffect(() => {
    document.body.classList.toggle("cms-drawer-open", mobileSidebarOpen);
    return () => document.body.classList.remove("cms-drawer-open");
  }, [mobileSidebarOpen]);
  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const sidebar = navigationRef.current, content = mainRef.current;
    const trigger = navigationTriggerRef.current;
    content?.setAttribute('inert', '');
    const controls = () => [...sidebar.querySelectorAll('a[href],button:not(:disabled)')].filter(node => node.getClientRects().length);
    controls()[0]?.focus();
    const trap = event => {
      if (event.key !== 'Tab') return;
      const items = controls(), first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    sidebar.addEventListener('keydown', trap);
    return () => { content?.removeAttribute('inert'); sidebar.removeEventListener('keydown', trap); trigger?.focus({ preventScroll:true }); };
  }, [mobileSidebarOpen]);
  const settingsRequestRef = useRef({ key: '', promise: null });
  const noticeId = useRef(0);
  const setNotice = (text, tone = 'success') => setNoticeState(text ? { text, tone, id: ++noticeId.current } : null);
  // Settings load one category at a time, so the saved pop-up preferences come
  // from the shared configuration until the Notifications category is opened.
  const [toastPreferences, setToastPreferences] = useState({});
  const toastPosition = toastPreferences.position;
  const toastDuration = toastPreferences.duration ?? 5;
  const autosaveTimer = useRef(null);
  const autosaveQueue = useRef(Promise.resolve());
  const draftCreatePromiseRef = useRef(null);
  const autosaveSequence = useRef(0);
  const formRef = useRef(form);
  const editingRef = useRef(editing);
  const skipDraftRestoreRef = useRef(false);
  const draftRestoreAttemptRef = useRef('');
  const lastAutosaveSignatureRef = useRef('');
  // Autosave writes drafts. A story that is already public must only change when
  // the editor chooses "Publish changes", so it never enters the autosave path.
  const editingPublishedRef = useRef(false);
  // Identifies one visit to the editor, so a slow save cannot touch the next one.
  const editorSessionRef = useRef(0);
  formRef.current = form;
  editingRef.current = editing;
  useEffect(() => {
    const values = settings?.values;
    if (!values || !('notifications.toastDuration' in values)) return;
    setToastPreferences({ position: values['notifications.toastPosition'], duration: values['notifications.toastDuration'] });
  }, [settings]);
  useEffect(() => {
    if (authLoading || !routeAuthorized) return undefined;
    let active = true;
    // Preferences only change how messages look, so a failure keeps the defaults.
    requestJson('/api/public/config').then(values => {
      if (active) setToastPreferences(current => ({ position: values['notifications.toastPosition'], duration: values['notifications.toastDuration'], ...current }));
    }).catch(() => {});
    return () => { active = false; };
  }, [authLoading, routeAuthorized]);
  const load = async (signal) => {
    if (!routeAuthorized) return;
    if (signal?.aborted) return;
    if (tab === 'news') { setNewsLoading(true); setNewsError(''); }
    const setters = [
      (news) => {
        // The visitor copy has no status and no photo links, so it must never be edited.
        if (!Array.isArray(news?.items) || news.items.some(item => !item?.status)) throw new Error('News could not be loaded. Try again.')
        setArticles(news.items)
        setNewsPagination({ page: news.page || 1, pages: news.pages || 1, total: news.total || 0 })
        setArticleCounts(news.statusCounts || { published: news.items.filter(item => item.status === 'published').length, draft: news.items.filter(item => item.status === 'draft').length })
      },
      (items) => {
        if (!Array.isArray(items)) throw new Error('The category list could not be read.')
        setCategories(items)
      },
      setOfficials,
      setBarangayRecords,
    ];
    const labels = [
      "News",
      "Categories",
      "Officials",
      "Barangays",
    ];
    const newsParams = new URLSearchParams({ limit: tab === 'news' ? '20' : tab === 'dashboard' ? '5' : '100' });
    if (tab === 'news') {
      newsParams.set('page', String(newsPage));
      for (const [key, value] of Object.entries(newsFilters)) if (value) newsParams.set(key, String(value));
    }
    const tasks = [
      { path: `/api/admin/news?${newsParams}`, tabs: ['dashboard','news','editor'] },
      { path: '/api/categories', tabs: ['dashboard','editor','categories'], startupSensitive: true },
      { path: '/api/officials', tabs: ['officials','barangays'] },
      { path: tab === 'barangays' ? '/api/admin/barangays' : '/api/barangays', tabs: ['barangays','officials'] },
    ].map((task,index)=>({...task,index})).filter(task=>task.tabs.includes(tab));
    if (tasks.some(task => task.index === 1)) setCategoryLoad({ loading: true, error: '' })
    const results = await Promise.allSettled(tasks.map(task => api(task.path, token, { signal, startupSensitive: task.startupSensitive })));
    if (signal?.aborted) return;
    const errors = [];
    results.forEach((result, taskIndex) => {
      const index = tasks[taskIndex].index;
      if (index === 1) {
        const failed = result.status === 'rejected' || !Array.isArray(result.value)
        setCategoryLoad({ loading: false, error: failed ? 'Categories could not be refreshed.' : '' })
        if (failed && tab === 'categories') return;
      }
      if (result.status === "fulfilled") { try { setters[index](result.value) } catch (error) { errors.push(`${labels[index]}: ${error.message}`); if (index === 0 && tab === 'news') setNewsError('News & events could not be loaded. Try again.') } }
      else errors.push(`${labels[index]}: ${result.reason.message}`);
    });
    if (tab === 'news') {
      const newsTaskIndex = tasks.findIndex(task => task.index === 0);
      if (results[newsTaskIndex]?.status === 'rejected') setNewsError('News & events could not be loaded. Try again.');
      setNewsLoading(false);
    }
    if (errors.length)
      setNotice(`Some information could not be loaded. ${errors.join(" ")}`, "error");
  };
  useEffect(() => {
    const contentTab = tab === 'news' || tab === 'editor';
    const allowedRoles = contentTab ? privilegedRoles : ['admin', 'super_admin'];
    if (authLoading || !routeAuthorized || !allowedRoles.includes(user?.role)) return;
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [authLoading, user?.id, user?.role, tab, routeAuthorized, newsPage, newsFilters, newsReloadRevision]);
  useEffect(() => {
    if (tab !== 'dashboard' || !canViewAccess) return undefined;
    const controller = new AbortController();
    setAccessActivityLoading(true);
    setAccessActivityError('');
    routeRequest('/api/admin/access', { scope: `cms:${user?.id || 'admin'}:access-activity`, signal: controller.signal, force: accessActivityRevision > 0 })
      .then(data => setAccessActivity(Array.isArray(data?.activity) ? data.activity : []))
      .catch(error => { if (error.name !== 'AbortError') setAccessActivityError(error.message || 'Recent access activity could not be loaded.') })
      .finally(() => { if (!controller.signal.aborted) setAccessActivityLoading(false) });
    return () => controller.abort();
  }, [tab, user?.id, canViewAccess, accessActivityRevision]);
  const draftStorageKey = (suffix) => `getafe-cms-draft:${user?.id || 'anonymous'}:${suffix}`;
  const draftSignature = (value) => {
    const payload = editorDraftPayload(value);
    delete payload.autosave_version;
    delete payload.status;
    return JSON.stringify(payload);
  };
  const editorFormFromArticle = (article) => ({
    ...article,
    gallery_images: article.gallery_images || [],
    featured_image: article.featured_image_path || article.featured_image || '',
    featured_image_preview: article.featured_image_path && article.featured_image !== article.featured_image_path ? article.featured_image : '',
    featured_video: article.featured_video_path || article.featured_video || '',
    featured_video_preview: article.featured_video_path && article.featured_video !== article.featured_video_path ? article.featured_video : '',
    published_at: toLocalDateTimeInput(article.published_at),
    event_start_at: toLocalDateTimeInput(article.event_start_at),
    event_end_at: toLocalDateTimeInput(article.event_end_at),
    event_location: article.event_location || '',
    event_performer: article.event_performer || '',
    event_price: article.event_price ?? '',
  });
  const persistLocalDraft = (value, id = editingRef.current) => {
    if (!user?.id || !hasDraftContent(value)) return;
    try {
      localStorage.setItem(draftStorageKey(id || 'new'), JSON.stringify({ id, form: editorDraftPayload(value), updatedAt: new Date().toISOString() }));
      localStorage.setItem(draftStorageKey('last'), id || 'new');
    } catch {
      // Local recovery is best-effort; the server draft remains authoritative.
    }
  };
  const createDraftOnce = (snapshot) => {
    if (editingRef.current) return Promise.resolve(null);
    if (draftCreatePromiseRef.current) return draftCreatePromiseRef.current;
    const session = editorSessionRef.current;
    const payload = { ...editorDraftPayload(snapshot), status: 'draft' };
    const promise = api('/api/news/drafts', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }).then(saved => {
      if (saved?.id && session === editorSessionRef.current) {
        editingRef.current = saved.id;
        setEditing(saved.id);
        try { localStorage.setItem(draftStorageKey('last'), saved.id); } catch { /* best effort */ }
      }
      return saved;
    }).finally(() => {
      if (draftCreatePromiseRef.current === promise) draftCreatePromiseRef.current = null;
    });
    draftCreatePromiseRef.current = promise;
    return promise;
  };
  const queueDraftAutosave = (snapshot, sequence) => {
    const session = editorSessionRef.current;
    autosaveQueue.current = autosaveQueue.current
      .catch(() => {})
      .then(async () => {
        if (session !== editorSessionRef.current || editingPublishedRef.current) return;
        const currentId = editingRef.current;
        const payload = { ...editorDraftPayload(snapshot), autosave_version: formRef.current.autosave_version, status: 'draft' };
        const saved = currentId
          ? await api(`/api/news/${currentId}/draft`, token, { method: 'PATCH', body: JSON.stringify(payload) })
          : await createDraftOnce(snapshot);
        if (session !== editorSessionRef.current) return;
        if (saved?.id) {
          const savedPath = saved.featured_image_path || saved.featured_image || '';
          setForm((current) => ({
            ...current,
            autosave_version: saved.autosave_version,
            ...(savedPath ? { featured_image: savedPath } : {}),
            ...(saved.featured_video_path || saved.featured_video ? { featured_video: saved.featured_video_path || saved.featured_video } : {}),
          }));
          setArticles((current) => current.some((article) => article.id === saved.id)
            ? current.map((article) => article.id === saved.id ? saved : article)
            : [saved, ...current]);
          persistLocalDraft(formRef.current, saved.id);
        }
        lastAutosaveSignatureRef.current = draftSignature(snapshot);
        if (sequence === autosaveSequence.current) setAutosaveState('saved');
      })
      .catch((error) => {
        if (sequence === autosaveSequence.current) {
          if (error.code === 'DRAFT_CONFLICT') setAutosaveState('conflict');
          else setAutosaveState('error');
        }
      });
  };
  useEffect(() => {
    if (tab !== 'editor' || !user?.id) return undefined;
    if (!hasDraftContent(form)) return undefined;
    const signature = draftSignature(form);
    if (editingPublishedRef.current) {
      setAutosaveState(signature === lastAutosaveSignatureRef.current ? '' : 'published-changes');
      return undefined;
    }
    persistLocalDraft(form);
    if (signature === lastAutosaveSignatureRef.current) return undefined;
    clearTimeout(autosaveTimer.current);
    setAutosaveState('unsaved');
    const sequence = ++autosaveSequence.current;
    autosaveTimer.current = setTimeout(() => queueDraftAutosave(formRef.current, sequence), 1100);
    return () => clearTimeout(autosaveTimer.current);
  }, [form, editing, tab, user?.id]);
  useEffect(() => {
    if (tab !== 'editor' || autosaveState !== 'published-changes') return undefined;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [tab, autosaveState]);
  useEffect(() => {
    if (tab !== 'editor' || !user?.id || draftRestoreAttemptRef.current === `${user.id}:editor`) return;
    if (skipDraftRestoreRef.current) {
      skipDraftRestoreRef.current = false;
      draftRestoreAttemptRef.current = `${user.id}:editor`;
      return;
    }
    let storedId = '';
    try { storedId = localStorage.getItem(draftStorageKey('last')) || ''; } catch { /* best effort */ }
    if (!storedId) {
      draftRestoreAttemptRef.current = `${user.id}:editor`;
      return;
    }
    if (storedId !== 'new') {
      const article = articles.find((item) => item.id === storedId && item.status === 'draft');
      if (!article) return;
      let recoveredArticle = article;
      try {
        const raw = localStorage.getItem(draftStorageKey(storedId));
        const recovered = raw ? JSON.parse(raw) : null;
        if (recovered?.form && hasDraftContent(recovered.form)) {
          const featuredPath = recovered.form.featured_image || '';
          const videoPath = recovered.form.featured_video || '';
          const urls = new Map((article.gallery_images || []).map(image => [image.storage_path, image.url]));
          recoveredArticle = {
            ...article,
            ...recovered.form,
            featured_image_path: featuredPath,
            featured_image: featuredPath === article.featured_image_path ? article.featured_image : featuredPath,
            featured_video_path: videoPath,
            featured_video: videoPath === article.featured_video_path ? article.featured_video : videoPath,
            gallery_images: (recovered.form.gallery_images || []).map(image => ({ ...image, url: urls.get(image.storage_path) })),
          };
        }
      } catch { /* best effort */ }
      const restoredForm = editorFormFromArticle(recoveredArticle);
      setForm(restoredForm);
      setEditing(article.id);
      lastAutosaveSignatureRef.current = draftSignature(restoredForm);
      setAutosaveState('saved');
    } else {
      try {
        const raw = localStorage.getItem(draftStorageKey('new'));
        const recovered = raw ? JSON.parse(raw) : null;
        if (recovered?.form && hasDraftContent(recovered.form)) {
          setForm({ ...blank, ...recovered.form });
          setEditing(null);
          setAutosaveState('recovered');
        }
      } catch { /* best effort */ }
    }
    draftRestoreAttemptRef.current = `${user.id}:editor`;
  }, [tab, user?.id, articles]);
  const permissionSignature = Array.isArray(user?.permissions) ? user.permissions.join('|') : '';
  useEffect(() => {
    if (authLoading || !routeAuthorized || !["admin", "super_admin"].includes(user?.role) || tab !== "settings") return undefined;
    const category = routeState?.category || 'general';
    const path = ['status', 'history'].includes(category)
      ? '/api/admin/settings'
      : `/api/admin/settings/${encodeURIComponent(category)}`;
    const key = `${user.id}:${permissionSignature}:${path}`;
    let promise = settingsRequestRef.current.key === key ? settingsRequestRef.current.promise : null;
    if (!promise) {
      promise = api(path, token);
      settingsRequestRef.current = { key, promise };
      // Share only a request that is still running. A finished one may be older than the last save.
      const release = () => {
        if (settingsRequestRef.current.promise === promise) settingsRequestRef.current = { key: '', promise: null };
      };
      promise.then(release, release);
    }
    let active = true;
    setSettingsLoading(true);
    setSettingsError('');
    promise
      .then(body => { if (active) setSettings(body); })
      .catch(error => { if (active && error?.name !== 'AbortError') setSettingsError(error.message || 'Settings could not be loaded.'); })
      .finally(() => { if (active) setSettingsLoading(false); });
    return () => { active = false; };
  }, [authLoading, permissionSignature, routeAuthorized, routeState?.category, settingsAttempt, tab, user?.id, user?.role]);
  const saveArticle = async (e) => {
    e.preventDefault();
    if (saving || newsMediaUpload) return;
    const contentText = String(form.content || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ').trim();
    const containsMedia = /<(?:img|audio|video)\b/i.test(String(form.content || ''));
    if (!contentText && !containsMedia) {
      setNewsMediaError('Add article text or media before saving.');
      newsContentRef.current?.commands?.focus();
      return;
    }
    setNewsMediaError('');
    setSaving(true);
    clearTimeout(autosaveTimer.current);
    autosaveTimer.current = null;
    ++autosaveSequence.current;
    try {
      await autosaveQueue.current.catch(() => {});
      const payload = editorDraftPayload(form);
      const currentEditing = editingRef.current;
      let draft = currentEditing ? null : await createDraftOnce(form);
      const articleId = currentEditing || draft?.id;
      const saved = form.status === 'published'
        ? await api(`/api/news/${articleId}`, token, { method: 'PUT', body: JSON.stringify({ ...payload, status: 'published' }) })
        : (currentEditing
          ? await api(`/api/news/${articleId}`, token, { method: 'PUT', body: JSON.stringify({ ...payload, status: 'draft' }) })
          : draft);
      if (saved?.id) {
        setArticles(current => current.map(article =>
          article.id === saved.id
            ? saved
            : saved.is_important ? { ...article, is_important: false } : article
        ));
      }
      setNotice(editing ? "Content updated." : "Content created.");
      try {
        localStorage.removeItem(draftStorageKey(editing || 'new'));
        localStorage.removeItem(draftStorageKey(saved?.id || editing || 'new'));
        if (localStorage.getItem(draftStorageKey('last')) === (saved?.id || editing)) localStorage.removeItem(draftStorageKey('last'));
      } catch { /* best effort */ }
      ++editorSessionRef.current;
      lastAutosaveSignatureRef.current = '';
      editingPublishedRef.current = false;
      setAutosaveState('');
      setForm(blank);
      editingRef.current = null;
      setEditing(null);
      if (form.content_type === 'resolution') {
        setNewsFilters({ type: 'resolution' });
        setNewsPage(1);
      }
      navigate(ROUTES.admin.news);
    } catch (e) {
      setNotice(e.message, "error");
    } finally {
      setSaving(false);
    }
  };
  const askConfirm = (title, message, action, options = {}) =>
    setConfirmDialog({ title, message, action, ...options });
  const openMediaReferenceDialog = (items, { selectedCount = items.length, deletedCount = 0 } = {}) => {
    const protectedById = new Map();
    items.forEach(item => {
      const mediaItem = media.find(candidate => candidate.id === item.id);
      const existing = protectedById.get(item.id) || {
        id: item.id,
        filename: mediaItem?.original_filename || mediaItem?.name || mediaItem?.storage_path?.split('/').at(-1) || 'Untitled image',
        storageFilename: mediaItem?.storage_path?.split('/').at(-1) || '',
        previewUrl: mediaItem?.preview_url || '',
        references: [],
      };
      (item.references || []).forEach(reference => {
        const key = `${reference.content_type || 'other'}:${reference.content_id || reference.title || ''}`;
        const matching = existing.references.find(candidate => `${candidate.content_type || 'other'}:${candidate.content_id || candidate.title || ''}` === key);
        if (matching) matching.roles = [...new Set([...(matching.roles || []), ...(reference.roles || [])])];
        else existing.references.push(reference);
      });
      protectedById.set(item.id, existing);
    });
    const protectedItems = [...protectedById.values()].map(item => ({
      ...item,
      storageFilename: item.storageFilename && item.storageFilename !== item.filename ? item.storageFilename : '',
    }));
    const protectedCount = protectedItems.length;
    askConfirm(
      protectedCount === 1 ? "Media is currently in use" : "Some media is currently in use",
      protectedCount === 1
        ? "This media item is referenced by existing content and cannot be deleted until those references are removed."
        : "Some selected media items are referenced by existing content and cannot be deleted until those references are removed.",
      null,
      {
        kind: 'media-references',
        mediaItems: protectedItems,
        selectedCount,
        deletedCount,
        returnFocus: mediaDeleteTriggerRef.current || (document.activeElement instanceof HTMLElement ? document.activeElement : null),
      },
    );
  };
  const deleteMediaRequest = async (ids, force = false) => {
    const uniqueIds = [...new Set(ids)];
    let response;
    try {
      response = uniqueIds.length === 1
        ? await api(`/api/media/${uniqueIds[0]}`, token, {
            method: "DELETE",
            body: JSON.stringify({ force }),
          })
        : await api("/api/media", token, {
            method: "DELETE",
            body: JSON.stringify({ ids: uniqueIds, force }),
          });
    } catch (error) {
      if (!force && error.code === "MEDIA_REFERENCED") {
        openMediaReferenceDialog([{ id: uniqueIds[0], references: error.references }], { selectedCount: uniqueIds.length });
        return { keepOpen: true };
      }
      throw new Error(error.error || error.message);
    }

    const results = uniqueIds.length === 1
      ? [{ id: uniqueIds[0], success: true, ...response }]
      : response.results || [];
    const deletedIds = results.filter((result) => result.success).map((result) => result.id);
    const blocked = results.filter((result) => !result.success && result.code === "MEDIA_REFERENCED");
    if (deletedIds.length) {
      setMedia((items) => items.filter((item) => !deletedIds.includes(item.id)));
      setSelectedMedia((items) => items.filter((id) => !deletedIds.includes(id)));
      invalidateCachedPrefix('cms:media:');
      setMediaFolderRevision(current => current + 1);
    }
    if (blocked.length && !force) {
      openMediaReferenceDialog(
        blocked,
        { selectedCount: uniqueIds.length, deletedCount: deletedIds.length },
      );
      return { keepOpen: true };
    }

    const failures = results.filter((result) => !result.success);
    if (failures.length) {
      const detail = failures.length === 1
        ? failures[0].error
        : `${failures.length} item${failures.length === 1 ? "" : "s"} could not be deleted.`;
      setNotice(deletedIds.length ? `${deletedIds.length} media deleted. ${detail}` : detail, "error");
    } else {
      setNotice(`${deletedIds.length === 1 ? "Media deleted" : `${deletedIds.length} media deleted`}. The file${deletedIds.length === 1 ? " was" : "s were"} permanently removed from the Media Library and storage.`);
    }
  };
  const openEditor = (article, type = 'news') => {
    clearTimeout(autosaveTimer.current);
    ++autosaveSequence.current;
    ++editorSessionRef.current;
    draftCreatePromiseRef.current = null;
    // The chosen item always wins over a locally recovered draft.
    skipDraftRestoreRef.current = true;
    const next = article ? editorFormFromArticle(article) : { ...blank, content_type: type, ...(type === 'resolution' ? { show_in_news: false, show_in_upcoming: false, show_in_events: false, show_on_homepage: false, send_to_newsletter: false } : {}) };
    formRef.current = next;
    editingRef.current = article?.id || null;
    editingPublishedRef.current = article?.status === 'published';
    lastAutosaveSignatureRef.current = article ? draftSignature(next) : '';
    setForm(next);
    setEditing(article?.id || null);
    setAutosaveState('');
    setNewsMediaError('');
    setBrokenGalleryImages({});
    navigate(ROUTES.admin.editor);
  };
  const removeArticle = async (id) =>
    askConfirm(
      "Delete content item?",
      `“${articles.find(item => item.id === id)?.title || "Untitled draft"}” will be permanently removed.`,
      async () => {
        await api(`/api/news/${id}`, token, { method: "DELETE" });
        setSelectedArticles(current => current.filter(value => value !== id));
        forgetDeletedArticles([id]);
        setNotice("Content deleted.");
        load();
      },
    );
  // The editor keeps its last item in memory. Drop it once that item is deleted,
  // so returning to the editor cannot save to something that no longer exists.
  const forgetDeletedArticles = (ids) => {
    if (!editingRef.current || !ids.includes(editingRef.current)) return;
    clearTimeout(autosaveTimer.current);
    ++editorSessionRef.current;
    editingRef.current = null;
    editingPublishedRef.current = false;
    lastAutosaveSignatureRef.current = '';
    formRef.current = blank;
    setForm(blank);
    setEditing(null);
    setAutosaveState('');
  };
  const bulkAction = (action, ids) => {
    if (!ids.length) return;
    const run = async () => {
      await api("/api/news/bulk", token, {
        method: "POST",
        body: JSON.stringify({ ids, action }),
      });
      setSelectedArticles([]);
      forgetDeletedArticles(action === "delete" ? ids : []);
      setNotice({ delete: "Selected content deleted.", published: "Selected content published.", draft: "Selected content moved to drafts." }[action]);
      load();
    };
    if (action === "delete")
      askConfirm(
        "Delete selected articles?",
        `${ids.length} article${ids.length === 1 ? "" : "s"} will be permanently removed.`,
        run,
      );
    else run().catch((e) => setNotice(e.message, "error"));
  };
  const reorderGalleryImage = (index, offset) => setForm(current => {
    const images = [...(current.gallery_images || [])];
    const next = index + offset;
    if (next < 0 || next >= images.length) return current;
    [images[index], images[next]] = [images[next], images[index]];
    return { ...current, gallery_images: images.map((image, position) => ({ ...image, position })) };
  });
  const moveGalleryImageTo = (index, targetIndex) => setForm(current => {
    const images = [...(current.gallery_images || [])];
    if (index < 0 || index >= images.length || targetIndex < 0 || targetIndex >= images.length || index === targetIndex) return current;
    const [image] = images.splice(index, 1);
    images.splice(targetIndex, 0, image);
    return { ...current, gallery_images: images.map((item, position) => ({ ...item, position })) };
  });
  const removeGalleryImage = index => setForm(current => {
    const images = current.gallery_images || [];
    const removed = images[index];
    const removedPath = removed?.storage_path;
    const next = images.filter((_, itemIndex) => itemIndex !== index).map((item, position) => ({ ...item, position }));
    const featuredWasRemoved = removedPath && removedPath === current.featured_image;
    return {
      ...current,
      gallery_images: next,
      ...(featuredWasRemoved ? { featured_image: '', featured_image_preview: '' } : {}),
    };
  });
  // A photo without a file link cannot be shown or saved.
  const isBlankGalleryImage = image => !image?.storage_path && !image?.media_id && !image?.url;
  const galleryCount = (form.gallery_images || []).length;
  const blankGalleryCount = (form.gallery_images || []).filter(isBlankGalleryImage).length;
  const removeBlankGalleryImages = () => setForm(current => ({
    ...current,
    gallery_images: (current.gallery_images || []).filter(image => !isBlankGalleryImage(image)).map((image, position) => ({ ...image, position })),
  }));
  const setFeaturedGalleryImage = index => setForm(current => {
    const image = (current.gallery_images || [])[index];
    if (!image?.storage_path) return current;
    return {
      ...current,
      featured_image: image.storage_path,
      featured_image_preview: image.preview || image.url || image.preview_url || '',
    };
  });
  const setFeaturedMedia = item => {
    setForm(current => ({ ...current, featured_image: item.storage_path, featured_image_preview: item.preview_url }));
    setFeaturedPickerOpen(false);
  };
  const setFeaturedVideo = item => {
    setForm(current => ({ ...current, featured_video: item.storage_path, featured_video_preview: item.preview_url }));
    setFeaturedVideoPickerOpen(false);
  };
  const addSelectedMediaToGallery = items => {
    setForm(current => {
      const images = current.gallery_images || [];
      const paths = new Set(images.map(image => image.storage_path));
      const additions = items.filter(item => !paths.has(item.storage_path)).map((item, index) => ({
        id: item.id, storage_path: item.storage_path, alt: '', caption: '', position: images.length + index, url: item.preview_url,
      }));
      return { ...current, gallery_images: [...images, ...additions] };
    });
    setGalleryLibraryOpen(false);
  };
  const addSelectedMediaToContent = items => {
    const editor = newsContentRef.current;
    if (!editor || editor.isDestroyed) {
      setNewsMediaError('The content editor is still loading. Please select the media again.');
      return;
    }
    try {
      items.forEach(item => editor.chain().focus().insertContent(articleMediaMarkup(item)).run());
      setNewsMediaError('');
    } catch (error) {
      setNewsMediaError(error.message || 'The selected media could not be added.');
      return;
    }
    setContentLibraryOpen(false);
  };
  const uploadNewsMedia = async (event, target) => {
    const input = event.currentTarget;
    const files = [...input.files];
    input.value = '';
    if (!files.length || newsMediaUpload || saving) return;
    setNewsMediaUpload(target);
    setNewsMediaError('');
    const failures = [];
    let cooldownMessage = '';
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        if (!input.isConnected) break;
        let completed = false;
        let attempts = 0;
        while (!completed && attempts < 4 && input.isConnected) {
          attempts += 1;
          try {
            const item = await uploadMediaFile(file, { context: 'news' });
            if (!input.isConnected) break;
            if (target === 'featured') setFeaturedMedia(item);
            else if (target === 'featured-video') setFeaturedVideo(item);
            else addSelectedMediaToGallery([item]);
            completed = true;
          } catch (error) {
            if (error.code !== 'rate_limited' && error.code !== 'temporarily_blocked') {
              failures.push(file.name + ' — ' + error.message);
              completed = true;
              continue;
            }
            if (attempts >= 4) {
              failures.push(file.name + ' — ' + error.message);
              continue;
            }
            const waitSeconds = Math.min(300, Math.max(1, Number(error.retryAfter) || attempts * 2));
            cooldownMessage = `Upload limit reached. Retrying the remaining files in ${waitSeconds} seconds…`;
            if (input.isConnected) setNewsMediaError(cooldownMessage);
            await new Promise(resolve => window.setTimeout(resolve, waitSeconds * 1000));
          }
        }
      }
      if (input.isConnected && (failures.length || cooldownMessage)) {
        setNewsMediaError([cooldownMessage && 'Some files could not be uploaded after automatic retries.', ...failures].filter(Boolean).join(' '));
      }
    } finally {
      setNewsMediaUpload('');
    }
  };
  const newsUploadControl = (target, label, subject) => can('content.media.manage') && (
    <label className="media-folder-upload">
      <Plus size={16} aria-hidden="true" />{newsMediaUpload === target ? 'Uploading…' : label}<span className="sr-only"> {subject}</span>
      <input type="file" accept={target === 'featured-video' ? 'video/mp4,video/x-m4v,video/webm,video/quicktime' : 'image/jpeg,image/png,image/webp,image/avif'} multiple={target === 'gallery'}
        disabled={Boolean(newsMediaUpload) || saving} onChange={event => uploadNewsMedia(event, target)} />
    </label>
  );
  const galleryImageUrl = image => image.preview || image.url || image.preview_url || image.storage_path || '';
  const galleryImageKey = (image, index) => image.id || image.storage_path || image.url || `gallery-${index}`;
  const copyMediaUrl = async item => {
    if (!item.preview_url) {
      setNotice('This file has no usable preview URL to copy.', 'error');
      return;
    }
    try {
      await navigator.clipboard.writeText(new URL(item.preview_url, window.location.origin).href);
      setNotice('Preview URL copied.');
    } catch {
      setNotice('The preview URL could not be copied on this device.', 'error');
    }
  };
  if (authLoading) return null;
  if (!user) return <Navigate to="/auth/login" replace />;
  if (!privilegedRoles.includes(user.role))
    return <Navigate to="/" replace />;
  const addContent = (type = 'news') => openEditor(null, type);
  if (!requestedModuleAccess) return <main className="cms citizen-portal portal-v2 admin-portal"><ModuleNotFoundPage home={location.pathname.startsWith(`${ROUTES.admin.settings}/`) ? ROUTES.admin.setting('general') : undefined} /></main>;
  if (!routeAuthorized) return <main className="cms citizen-portal portal-v2 admin-portal"><ModuleAccessDeniedPage /></main>;
  const published = articleCounts.published;
  const navigationGroups = adminNavigationFor(key => hasModulePermission(resolveModule('admin', key), user)
    && getProtectedRouteState({ user, requiredRole: 'admin', pathname: ADMIN_MODULE_PATHS[key] }) === 'allowed');
  const activeSectionId = adminSectionOf(activeAdminModule);
  const activeSection = navigationGroups.flatMap(({ sections }) => sections).find(({ id }) => id === activeSectionId);
  const adminTools = navigationGroups.flatMap(({ sections }) => sections).flatMap(section => section.tabs.map(tool => ({
    ...tool, name: section.tabs.length > 1 && tool.label !== section.label ? `${section.label}: ${tool.label}` : tool.label,
  })));
  const adminToolQuery = adminSearch.trim().toLowerCase();
  const matchingTools = adminToolQuery ? adminTools.filter(({ name, find = '' }) => `${name} ${find}`.toLowerCase().includes(adminToolQuery)) : [];

  const selectTab = (key) => {
    setProfileMenuOpen(false);
    navigate(ADMIN_MODULE_PATHS[key] || ROUTES.admin.root);
    setMobileSidebarOpen(false);
  };
  return (
    <main className={`cms citizen-portal portal-v2 admin-portal${tab === "settings" ? " cms-settings" : ""}${readOnlyTester ? ' qa-readonly-shell' : ''}`}>
      {mobileSidebarOpen && <button className="portal-scrim" aria-label="Close navigation" onClick={() => setMobileSidebarOpen(false)}/>}
      <aside ref={navigationRef} role={mobileSidebarOpen ? 'dialog' : undefined} aria-modal={mobileSidebarOpen || undefined} className={`citizen-sidebar ${mobileSidebarOpen ? 'open' : ''}`} aria-label="Admin navigation" id="cms-navigation">
        <div className="citizen-sidebar-brand"><img src="/assets/getafe-seal.png" alt="Municipality of Getafe seal"/><span>ADMIN PORTAL<small>Municipality of Getafe</small></span></div>
        <nav className="portal-nav">{navigationGroups.map(({ group, sections }) => <div key={group}><small>{group}</small>{sections.map(({ id: key, label, target }) => { const Icon = navigationIcons[key] || FileText; const active = activeSectionId === key; return <Link to={ADMIN_MODULE_PATHS[target]} className={active ? 'portal-nav-item active' : 'portal-nav-item'} aria-current={active ? 'page' : undefined} onClick={() => { setProfileMenuOpen(false); setMobileSidebarOpen(false); }} key={key}><Icon size={17}/>{label}</Link>; })}</div>)}{readOnlyTester && <div><small>Public website</small>{[['content','/news','Browse news'],['services','/services','Municipal services'],['directory','/barangays','Barangay directory'],['public_data','/data','Open data']].filter(([module]) => user.qaModules?.includes(module)).map(([module,path,label]) => <NavLink key={module} to={path} className={({ isActive }) => isActive ? 'portal-nav-item active' : 'portal-nav-item'} onClick={() => { setProfileMenuOpen(false); setMobileSidebarOpen(false); }}>{label}</NavLink>)}</div>}{!readOnlyTester && <div><small>Staff workspace</small><NavLink to="/app/staff/e-requests" className={({ isActive }) => isActive ? 'portal-nav-item active' : 'portal-nav-item'} onClick={() => { setProfileMenuOpen(false); setMobileSidebarOpen(false); }}><ClipboardList size={17}/>E-service requests</NavLink></div>}</nav>
      </aside>
      <section ref={mainRef} className="citizen-main">
        <header className="citizen-topbar"><div className="portal-breadcrumb"><button ref={navigationTriggerRef} className="citizen-menu-toggle" onClick={() => setMobileSidebarOpen(true)} aria-label="Open navigation" aria-expanded={mobileSidebarOpen} data-icon-button="ghost"><Menu size={21}/></button></div>
          <div className="citizen-top-actions">
            <div className="portal-service-search-compact admin-toolbar-search"><label htmlFor="admin-search">Search admin tools</label><div className="portal-search-input"><Search size={18} aria-hidden="true"/><input id="admin-search" type="search" placeholder="Search admin tools…" value={adminSearch} onChange={event => setAdminSearch(event.target.value)}/></div>{adminSearch.trim() && <div className="portal-popover">{matchingTools.map(({ module, name }) => <button type="button" key={module} onClick={() => { selectTab(module); setAdminSearch(''); }}>{name}</button>)}{!matchingTools.length && <p>No matching tools.</p>}</div>}</div>
            {readOnlyTester && <span className="qa-role-badge"><ShieldCheck size={14}/>QA Tester</span>}
            <div className="portal-popover-anchor" ref={accountMenuRef} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setProfileMenuOpen(false); }}><button ref={accountButtonRef} type="button" className="citizen-profile-button" aria-label="Open account menu" aria-expanded={profileMenuOpen} aria-haspopup="menu" aria-controls={profileMenuOpen ? 'admin-account-menu' : undefined} onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setProfileMenuOpen(true); requestAnimationFrame(() => accountMenuRef.current?.querySelector('[role="menuitem"]')?.focus()); } }} onClick={() => setProfileMenuOpen(value => !value)}><SecureAdminAvatar className="citizen-avatar" src={!avatarBroken ? user.avatar_url : ''} initials={avatarInitials} onFailure={() => setAvatarBroken(true)} /><b>{user.name}</b><ChevronDown size={15}/></button>{profileMenuOpen && <div id="admin-account-menu" className="portal-popover portal-profile-menu" role="menu" aria-label="Account" onKeyDown={event => { const items = [...event.currentTarget.querySelectorAll('[role="menuitem"]')]; const index = items.indexOf(document.activeElement); let next; if (event.key === 'ArrowDown') next = (index + 1) % items.length; else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length; else if (event.key === 'Home') next = 0; else if (event.key === 'End') next = items.length - 1; if (next !== undefined) { event.preventDefault(); items[next].focus(); } }}>{!readOnlyTester && <><button role="menuitem" onClick={() => { setProfileMenuOpen(false); setAccountOpen(true); }}><UserRound size={15}/>My Account</button><button role="menuitem" onClick={() => { setProfileMenuOpen(false); selectTab('settings'); }}><SettingsIcon size={15}/>Settings</button></>}<button role="menuitem" onClick={async () => { setProfileMenuOpen(false); const result = await logout(); if (result.ok) navigate('/auth/login', { replace: true }); else setNotice(result.error); }}><LogOut size={15}/>Sign out</button></div>}</div>
          </div>
        </header>
        <div className="cms-main citizen-content" id="admin-content">
        {can('settings.database.edit') && !(tab === 'settings' && routeState?.category === 'database') && <DatabaseUpdateNotice />}
        {activeSection && !activeSection.ownTabs && tab !== 'editor' && <AdminSectionTabs label={activeSection.label} tabs={activeSection.tabs} active={activeAdminModule} />}
        {accountOpen && !readOnlyTester && <ModalDialog labelledBy="admin-account-title" describedBy="admin-account-description" returnFocusRef={accountButtonRef} themeClass="cms admin-portal" onClose={() => setAccountOpen(false)}><section className="profile-modal-card admin-account-modal"><section className="citizen-panel portal-form">
          <header className="admin-account-header">
            <div className="profile-photo"><SecureAdminAvatar src={!avatarBroken ? user.avatar_url : ''} initials={avatarInitials} alt={`${user.name || 'Administrator'} profile`} onFailure={() => setAvatarBroken(true)} /></div>
            <div className="admin-account-header-copy">
              <h2 id="admin-account-title">Personal and contact information</h2>
              <p id="admin-account-description">Your administrator account information.</p>
              <button type="button" className="profile-photo-button" onClick={() => avatarInputRef.current?.click()} disabled={avatarBusy} aria-busy={avatarBusy}><Camera size={16}/><span>{avatarBusy ? 'Uploading…' : user.avatar_url && !avatarBroken ? 'Change photo' : 'Upload profile photo'}</span></button>
              <input ref={avatarInputRef} className="admin-account-photo-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadAvatar} disabled={avatarBusy}/>
              <small className="profile-photo-help">JPG, PNG or WebP · up to 5 MB</small>
              {avatarError && <p className="portal-error" role="alert">{avatarError}</p>}
            </div>
            <button type="button" className="profile-form-close" aria-label="Close" onClick={() => setAccountOpen(false)} data-icon-button="ghost"><X size={19} aria-hidden="true"/></button>
          </header>

          <section className="admin-account-section" aria-labelledby="admin-account-information-title">
            <h3 id="admin-account-information-title">Account information</h3>
            <dl className="admin-account-grid">
              <div><dt>Employee ID</dt><dd>{user.eid ? `EID ${user.eid}` : 'Not assigned'}</dd></div>
              <div><dt>Full name</dt><dd>{user.name || 'Not available'}</dd></div>
              <div><dt>Email address</dt><dd>{user.email || 'Not available'}<small>Used for sign-in and account notifications.</small></dd></div>
              <div className="admin-account-grid-wide"><dt>Role</dt><dd>{roleLabels[user.role]}</dd></div>
            </dl>
          </section>

          <section className="admin-account-section admin-account-security" aria-labelledby="admin-account-security-title">
            <h3 id="admin-account-security-title">Security</h3>
            <div className="admin-security-row">
              <div><h4>Password</h4><p>Keep your administrator account secure by updating your password regularly.</p></div>
              <button ref={changePasswordButtonRef} type="button" className="citizen-secondary" onClick={() => setPasswordOpen(true)}>Change password</button>
            </div>
            <div className="admin-authenticator"><h4>Authenticator</h4><AuthenticatorSettings /></div>
          </section>
        </section></section></ModalDialog>}
        {passwordOpen && !readOnlyTester && <PasswordChangeModal onClose={() => setPasswordOpen(false)} returnFocusRef={changePasswordButtonRef} />}
        {['users', 'groups', 'permissions', 'policies', 'audit', 'access'].includes(tab) && <AdminAccessManagement currentUser={user} onOpen={key => navigate(ADMIN_MODULE_PATHS[key])} initialTab={tab === 'access' ? (user.permissions?.includes('users.view') ? 'users' : 'testers') : tab}/>}
        {tab === 'errors' && <AdminErrorLogs canManage={can('system.errors.manage')} />}
        {tab === 'developer-feedback' && <AdminDeveloperFeedback user={user} canManage={can('developer.feedback.manage')} />}
        {tab === 'emergency' && <AdminEmergencyManagement user={user} />}
        {tab === 'calendar' && <AdminCalendarManagement canManage={can('calendar.manage')} canVerify={can('calendar.verify')} canSync={can('calendar.sync')} />}
        {tab === 'streaming' && <AdminLiveStreaming user={user} />}
        <AdminToast notice={notice} position={toastPosition} duration={toastDuration} onDismiss={() => setNotice(null)} />
        {tab === "public-content" && <AdminPublicContent />}
        {tab === "newsletter" && <AdminNewsletter canManageEmail={can('system.settings.manage')} />}
        {tab === "departments" && <AdminDepartments canManageMedia={can("content.media.manage")} onNotice={setNotice} />}
        {tab === "service-catalog" && <AdminEservices />}
        {tab === "search" && <SearchManagement />}
        {tab === "discover" && <AdminDestinations canManageMedia={can("content.media.manage")} onNotice={setNotice} />}
        {tab === "dashboard" && (
          <div className="cms-dashboard">
            <header className="cms-dashboard-heading">
              <div><p>{new Date().toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</p><h1>Admin dashboard</h1></div>
              {!readOnlyTester && hasModulePermission(resolveModule('admin','editor'), user) && <button type="button" className="citizen-primary" onClick={() => addContent()}><Plus size={17}/> Add content</button>}
            </header>
            <section className="cms-dashboard-stats" aria-label="Content overview">
              {[
                ['Published', Newspaper, published, 'news', 'published'],
                ['Drafts', FileText, articleCounts.draft, 'news', 'draft'],
                ['Categories', Tags, categoryLoad.loading || categoryLoad.error ? '—' : categories.length, 'categories'],
              ].filter(([, , , key]) => hasModulePermission(resolveModule('admin',key), user)).map(([label, Icon, value, key, status]) =>
                <NavLink key={label} to={ADMIN_MODULE_PATHS[key]} onClick={() => {
                  if (status) { setNewsPage(1); setNewsFilters({ status }); }
                }}><Icon size={20} aria-hidden="true"/><span>{label}</span><strong>{value}</strong><ArrowRight size={15} aria-hidden="true"/></NavLink>
              )}
            </section>
            {hasModulePermission(resolveModule('admin','news'), user) && <section className="citizen-panel admin-recent"><div className="citizen-panel-head"><h2>Recent content</h2><NavLink to={ROUTES.admin.news}>View all<ArrowRight size={14}/></NavLink></div>
            <ArticleTable
              articles={articles.slice(0, 5)}
              selected={selectedArticles}
              setSelected={setSelectedArticles}
              onBulkAction={bulkAction}
              edit={openEditor}
              remove={removeArticle}
              readOnly={readOnlyTester}
            />
            </section>}

            <div className="cms-dashboard-lower">
              <section className="cms-dashboard-tools"><h2>Administration</h2>
                <nav aria-label="Dashboard shortcuts">{[
                  ['Media library', Images, 'media'], ['Manage users', Users, 'access'],
                  ['Municipal officials', Users, 'officials'], ['Barangays', MapPin, 'barangays'],
                  ['Privacy requests', ShieldCheck, 'privacy'], ['Settings', SettingsIcon, 'settings'],
                ].filter(([, , key]) => hasModulePermission(resolveModule('admin',key), user)).map(([label, Icon, key]) =>
                  <NavLink key={key} to={ADMIN_MODULE_PATHS[key]}><Icon size={17}/><span>{label}</span><ArrowRight size={14}/></NavLink>
                )}</nav>
              </section>
            {canViewAccess && <section className="citizen-panel admin-activity-panel"><div className="citizen-panel-head"><h2><Clock3 size={18} aria-hidden="true"/> Recent access activity</h2><div className="admin-activity-actions"><button type="button" className="citizen-secondary" onClick={() => setAccessActivityRevision(value => value + 1)} disabled={accessActivityLoading} aria-label="Refresh recent access activity"><RefreshCw size={15} aria-hidden="true"/>Refresh</button><NavLink to={ADMIN_MODULE_PATHS.access}>View access management<ArrowRight size={14}/></NavLink></div></div>{accessActivityLoading ? <p role="status" className="admin-activity-state"><span className="page-loader-spinner" aria-hidden="true"/>Loading recent activity…</p> : accessActivityError ? <div className="admin-activity-state" role="alert"><span>{accessActivityError}</span><button type="button" onClick={() => setAccessActivityRevision(value => value + 1)}>Try again</button></div> : accessActivity.length ? <ol className="admin-activity-list">{accessActivity.slice(0, 5).map(item => <li key={item.id}><span className="admin-activity-icon"><ShieldCheck size={16} aria-hidden="true"/></span><div><strong>{accessActivityLabel(item.action)}</strong><p>{item.actor_label || 'System'} <span>·</span> {item.target_label || item.target_type || 'Access setting'}</p></div><time dateTime={item.created_at}>{accessActivityDate(item.created_at)}</time></li>)}</ol> : <p className="admin-activity-state">No access changes have been recorded yet.</p>}</section>}
            </div>
          </div>
        )}
        {tab === "news" && (
          <>
            <PageHeader title="News & announcements" actions={<><NavLink to="/resolutions">View SB Resolutions</NavLink>{!readOnlyTester && <><Button onClick={() => addContent('resolution')}>Add resolution</Button><Button onClick={() => addContent()}>Add content</Button></>}</>}/>
            {newsLoading && <p role="status">Loading news and events.</p>}
            {newsError && <div role="alert"><p>{newsError}</p><button type="button" onClick={() => setNewsReloadRevision(value => value + 1)}>Try again</button></div>}
            <ArticleTable
              articles={articles}
              filters={newsFilters}
              onFiltersChange={next => { setNewsFilters(next); setNewsPage(1); }}
              selected={selectedArticles}
              setSelected={setSelectedArticles}
              onBulkAction={bulkAction}
              edit={openEditor}
              remove={removeArticle}
              readOnly={readOnlyTester}
            />
            <nav className="cms-pagination" aria-label="News and events pages">
              <span>Showing {newsPagination.total ? (newsPagination.page - 1) * 20 + 1 : 0}–{Math.min(newsPagination.page * 20, newsPagination.total)} of {newsPagination.total}</span>
              <button type="button" disabled={newsLoading || newsPagination.page <= 1} onClick={() => setNewsPage(newsPagination.page - 1)}>Previous</button>
              <span>Page {newsPagination.page} of {newsPagination.pages}</span>
              <button type="button" disabled={newsLoading || newsPagination.page >= newsPagination.pages} onClick={() => setNewsPage(newsPagination.page + 1)}>Next</button>
            </nav>
          </>
        )}
        {tab === "editor" && (
          <form className="cms-editor" onSubmit={saveArticle}>
            <div className="cms-title">
              <h1>{form.content_type === 'resolution' ? (editing ? 'Edit SB resolution' : 'Add SB resolution') : (editing ? "Edit content" : "Add content")}</h1>
              {(can('ai.content.generate') || can('ai.content.translate')) && <AiContentStudio form={form} setForm={setForm} contentRef={newsContentRef} contentType={form.content_type || 'news'} canGenerate={can('ai.content.generate')} canTranslate={can('ai.content.translate')} />}
              {autosaveState && <span className={`cms-autosave-status cms-autosave-${autosaveState}`} role="status">
                {autosaveState === 'published-changes' ? 'Changes not published yet' : autosaveState === 'saving' || autosaveState === 'unsaved' ? 'Saving draft…' : autosaveState === 'retrying' ? 'Not saved — retrying…' : autosaveState === 'saved' ? 'Draft saved' : autosaveState === 'recovered' ? 'Recovered local draft' : autosaveState === 'conflict' ? 'Draft changed elsewhere' : autosaveState === 'error' ? 'Not saved — edit or save again' : 'Draft needs attention'}
              </span>}
            </div>
            <fieldset className="cms-form-section">
              <legend>Basic information</legend>
            <label>
              Title
              <input
                required
                value={form.title}
                onChange={(e) =>
                  setForm({
                    ...form,
                    title: e.target.value,
                    // Follow the title until someone sets their own address, and
                    // never change the address of a story that is already public.
                    slug: !editingPublishedRef.current && (!form.slug || form.slug === slugFromTitle(form.title))
                      ? slugFromTitle(e.target.value)
                      : form.slug,
                  })
                }
              />
            </label>
            <label>
              URL slug
              <input
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
              />
            </label>
            <label>
              Short excerpt
              <textarea
                required
                value={form.excerpt}
                onChange={(e) => setForm({ ...form, excerpt: e.target.value })}
              />
            </label>
            </fieldset>
            <fieldset className="cms-form-section">
              <legend>Article content</legend>
            <div className="cms-rich-editor-field" role="group" aria-labelledby="news-content-label">
              <span id="news-content-label" className="cms-rich-editor-label">Full content</span>
              <Suspense fallback={<div className="cms-rich-editor-loading" role="status">Loading editor…</div>}>
                <RichContentEditor value={form.content} editorRef={newsContentRef}
                  onChange={content => setForm(current => ({ ...current, content }))}
                  allowDocuments={can('content.media.manage')}
                  uploadFile={(file, kind) => uploadMediaFile(file, { context: kind === 'document' ? 'news' : 'news-inline' })}
                  onUploadingChange={uploading => setNewsMediaUpload(uploading ? 'content' : '')}
                  onBrowseLibrary={() => setContentLibraryOpen(true)} disabled={saving} />
              </Suspense>
            </div>
            {newsMediaError && <p className="cms-rich-editor-error" role="alert">{newsMediaError}</p>}
            </fieldset>
            <fieldset className="cms-form-section">
              <legend>Publication and schedule</legend>
            <div className="cms-row">
              <label>
                Content type
                <select value={form.content_type} onChange={(e) => { const content_type = e.target.value; setForm({ ...form, content_type, ...(content_type === 'resolution' ? { show_in_news: false, show_in_upcoming: false, show_in_events: false, show_on_homepage: false, send_to_newsletter: false, event_start_at: '', event_end_at: '', event_location: '', event_performer: '', event_price: '' } : editing ? {} : content_type === 'news' ? { show_in_news: true, show_in_upcoming: false, show_in_events: false } : { show_in_news: false, show_in_upcoming: true, show_in_events: true }) }); }}>
                  <option value="news">News</option>
                  <option value="event">Event</option>
                  <option value="meeting">Meeting</option><option value="resolution">SB Resolution</option>
                </select>
              </label>
              <label>
                Category
                <select
                  value={form.category_id ?? ""}
                  onChange={(e) =>
                    setForm({ ...form, category_id: e.target.value })
                  }
                >
                  <option value="">Uncategorised</option>
                  {categories.map((c) => (
                    <option value={c.id} key={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Content origin
                <select value={form.content_origin || 'human'} onChange={event => setForm({ ...form, content_origin: event.target.value })}>
                  <option value="human">Human-created</option>
                  <option value="ai_assisted">AI-assisted</option>
                  <option value="ai_generated">AI-generated</option>
                </select>
              </label>
              <label>
                Status
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                >
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                </select>
              </label>
              <label>
                Publication date
                <input
                  type="datetime-local"
                  value={form.published_at}
                  onChange={(e) =>
                    setForm({ ...form, published_at: e.target.value })
                  }
                />
              </label>
            </div>
            {['event', 'meeting'].includes(form.content_type) && <div className="cms-row"><label>Starts at<input required type="datetime-local" value={form.event_start_at} onChange={(e) => setForm({ ...form, event_start_at: e.target.value })} /></label><label>Ends at<input type="datetime-local" value={form.event_end_at} onChange={(e) => setForm({ ...form, event_end_at: e.target.value })} /></label></div>}
            {['event', 'meeting'].includes(form.content_type) && <>
              <div className="cms-row">
                <label>Place<input required={form.status === 'published'} maxLength={300} value={form.event_location ?? ''} placeholder="Santo Niño Parish, Getafe, Bohol" aria-describedby="event-details-help" onChange={(e) => setForm({ ...form, event_location: e.target.value })} /></label>
                <label>Performers or speakers (optional)<input maxLength={300} value={form.event_performer ?? ''} onChange={(e) => setForm({ ...form, event_performer: e.target.value })} /></label>
                <label>Ticket price in pesos (optional)<input type="number" min="0" max="99999999" step="0.01" inputMode="decimal" value={form.event_price ?? ''} aria-describedby="event-details-help" onChange={(e) => setForm({ ...form, event_price: e.target.value })} /></label>
              </div>
              <p className="cms-schedule-help" id="event-details-help">Google needs a place to list an event. For an online event, enter its web address as the place. Enter 0 if the event is free, or leave the price blank if it is not known.</p>
            </>}
            </fieldset>
            <fieldset className="cms-form-section">
              <legend>{form.content_type === 'resolution' ? 'Resolution publication' : 'Public visibility'}</legend>
              {form.content_type === 'resolution' ? <div className="cms-display-options"><p>Published resolutions appear only in the <NavLink to="/resolutions">SB Resolutions archive</NavLink>. Their publication date sets the archive month. They are excluded from News &amp; Updates, event listings, homepage announcements, and the news RSS feed.</p></div> : <fieldset className="cms-display-options"><legend>Display on</legend><p>Choose every public location where this single content item should appear.</p><div>
                <label><input type="checkbox" checked={Boolean(form.show_in_news)} onChange={(e) => setForm({ ...form, show_in_news: e.target.checked })} /> News page</label>
                <label><input type="checkbox" checked={Boolean(form.show_in_upcoming)} onChange={(e) => { const show_in_upcoming = e.target.checked; setForm(current => show_in_upcoming && current.content_type === 'news' ? { ...current, content_type: 'event', show_in_upcoming: true, show_in_events: true } : { ...current, show_in_upcoming }) }} /> Upcoming Events &amp; Meetings</label>
                <label><input type="checkbox" checked={Boolean(form.show_in_events)} onChange={(e) => setForm({ ...form, show_in_events: e.target.checked })} /> Events page (/events)</label>
                <label><input type="checkbox" checked={Boolean(form.show_on_homepage)} onChange={(e) => setForm({ ...form, show_on_homepage: e.target.checked })} /> Homepage</label>
              </div></fieldset>}
            {form.show_in_upcoming && <p className="cms-schedule-help" role="status">Upcoming content must be an Event or Meeting with a start date. Select the event type and enter “Starts at” above.</p>}
            {form.content_type !== 'resolution' && <label className="cms-important-control">
              <input
                type="checkbox"
                checked={Boolean(form.is_important)}
                onChange={(e) => setForm({ ...form, is_important: e.target.checked })}
                aria-describedby="important-announcement-help"
              />
              <span>
                Important announcement
                <small id="important-announcement-help">
                  Show the title and short excerpt in a popup when visitors open the landing page.
                  Only published articles whose publication date has arrived appear. Selecting this automatically
                  removes the status from any previous important announcement. Uncheck this option to leave none active.
                </small>
              </span>
            </label>}
            {form.content_type !== 'resolution' && <label className="cms-important-control">
              <input type="checkbox" checked={Boolean(form.send_to_newsletter)} onChange={event => setForm({ ...form, send_to_newsletter: event.target.checked })} />
              <span>Send to newsletter subscribers<small>Queue one email for each active, verified subscriber when this item becomes publicly available. Drafts are never delivered.</small></span>
            </label>}
            </fieldset>
            {form.content_type !== 'resolution' && <fieldset className="cms-form-section">
              <legend>Media</legend>
            <div className="article-media-grid">
              <ArticleMediaField title="Cover image" help="Shown on news cards and at the top of the article." value={form.featured_image}
                src={form.featured_image_preview || form.featured_image} disabled={Boolean(newsMediaUpload)}
                onRemove={() => setForm(current => ({ ...current, featured_image: '', featured_image_preview: '' }))}>
                {newsUploadControl('featured', 'Upload', 'cover image')}
                <button type="button" disabled={Boolean(newsMediaUpload)} onClick={() => setFeaturedPickerOpen(true)}>Choose from library<span className="sr-only"> for the cover image</span></button>
              </ArticleMediaField>
              <ArticleMediaField kind="video" title="Article video" help="Optional. Shown below the article title." value={form.featured_video}
                src={form.featured_video_preview || form.featured_video} disabled={Boolean(newsMediaUpload)}
                onRemove={() => setForm(current => ({ ...current, featured_video: '', featured_video_preview: '' }))}>
                {newsUploadControl('featured-video', 'Upload', 'article video')}
                <button type="button" disabled={Boolean(newsMediaUpload)} onClick={() => setFeaturedVideoPickerOpen(true)}>Choose from library<span className="sr-only"> for the article video</span></button>
              </ArticleMediaField>
            </div>
            {featuredPickerOpen && <MediaFolderPicker title="Choose cover image" kind="images" onClose={() => setFeaturedPickerOpen(false)} onSelect={([item]) => setFeaturedMedia(item)} />}
            {featuredVideoPickerOpen && <MediaFolderPicker title="Choose article video" kind="videos" onClose={() => setFeaturedVideoPickerOpen(false)} onSelect={([item]) => setFeaturedVideo(item)} />}
            <div className="cms-gallery-field">
              <div className="cms-gallery-header">
                <div>
                  <h3>Gallery images{galleryCount > 0 && <span className="cms-gallery-count">{galleryCount} {galleryCount === 1 ? 'photo' : 'photos'}</span>}</h3>
                  <p>{galleryCount > 1 ? 'Drag photos to change their order. ' : ''}Removing a photo here keeps it in the Media Library.</p>
                </div>
                <div className="article-media-actions">
                  {newsUploadControl('gallery', 'Upload', 'gallery images')}
                  <button type="button" disabled={Boolean(newsMediaUpload)} onClick={() => setGalleryLibraryOpen(true)}>Choose from library<span className="sr-only"> for the gallery</span></button>
                </div>
              </div>
              {blankGalleryCount > 0 && <div className="cms-gallery-blank" role="status">
                <p>{blankGalleryCount === 1 ? '1 photo is no longer linked to a file.' : `${blankGalleryCount} photos are no longer linked to a file.`} Remove {blankGalleryCount === 1 ? 'it' : 'them'} before saving, then add the photos again.</p>
                <div className="article-media-actions"><button type="button" onClick={removeBlankGalleryImages}>Remove {blankGalleryCount} blank {blankGalleryCount === 1 ? 'photo' : 'photos'}</button></div>
              </div>}
              {(form.gallery_images || []).length ? <div className="cms-gallery-grid" aria-label="Gallery images">
                {(form.gallery_images || []).map((image, index) => {
                  const imageKey = galleryImageKey(image, index);
                  const imageUrl = galleryImageUrl(image);
                  const isFeatured = Boolean(image.storage_path && image.storage_path === form.featured_image);
                  const isBroken = brokenGalleryImages[imageKey] || !imageUrl;
                  return <article
                    className={`cms-gallery-card${isFeatured ? ' is-featured' : ''}${draggedGalleryIndex === index ? ' is-dragging' : ''}`}
                    key={imageKey}
                    draggable
                    onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; setDraggedGalleryIndex(index); }}
                    onDragEnd={() => setDraggedGalleryIndex(null)}
                    onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; }}
                    onDrop={event => { event.preventDefault(); if (draggedGalleryIndex !== null) moveGalleryImageTo(draggedGalleryIndex, index); setDraggedGalleryIndex(null); }}
                  >
                    <div className="cms-gallery-preview-wrap">
                      <button type="button" className="cms-gallery-preview" aria-label={`View full image ${index + 1}`} onClick={() => !isBroken && setGalleryPreviewIndex(index)} disabled={isBroken}>
                        {isBroken ? <span className="cms-gallery-missing"><ImageOff size={24} aria-hidden="true" />Image unavailable</span> : <img src={imageUrl} alt={image.alt || `Gallery image ${index + 1}`} onError={() => setBrokenGalleryImages(current => ({ ...current, [imageKey]: true }))} />}
                      </button>
                      {isFeatured && <span className="cms-gallery-featured-badge">Featured</span>}
                      <span className="cms-gallery-drag-handle" aria-hidden="true" title="Drag to reorder"><GripVertical size={18} /></span>
                    </div>
                    <div className="cms-gallery-card-body">
                      <div className="cms-gallery-card-heading"><strong>Image {index + 1}</strong><span>{isFeatured ? 'Featured image' : `Position ${index + 1} of ${form.gallery_images.length}`}</span></div>
                      <label>Alt text<input value={image.alt || ''} aria-describedby={`gallery-alt-help-${index}`} onChange={event => setForm(current => ({ ...current, gallery_images: current.gallery_images.map((item, itemIndex) => itemIndex === index ? { ...item, alt: event.target.value } : item) }))} /></label>
                      <small className="cms-gallery-help" id={`gallery-alt-help-${index}`}>Describe the image for people using screen readers.</small>
                      <label>Caption (optional)<textarea value={image.caption || ''} onChange={event => setForm(current => ({ ...current, gallery_images: current.gallery_images.map((item, itemIndex) => itemIndex === index ? { ...item, caption: event.target.value } : item) }))} /></label>
                      <div className="cms-gallery-actions">
                        <button type="button" className={isFeatured ? 'is-featured-action' : ''} disabled={isFeatured || !image.storage_path} onClick={() => setFeaturedGalleryImage(index)}>{isFeatured ? <><Check size={16} aria-hidden="true" /> Featured image</> : 'Set as featured'}</button>
                        <div className="cms-gallery-menu-wrap" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setGalleryMenuOpen(null); }}>
                          <button type="button" className="cms-gallery-more" aria-label={`More actions for Image ${index + 1}`} aria-expanded={galleryMenuOpen === index} aria-haspopup="menu" onClick={() => setGalleryMenuOpen(current => current === index ? null : index)} data-icon-button="ghost"><MoreVertical size={19} aria-hidden="true" /></button>
                          {galleryMenuOpen === index && <div className="cms-gallery-action-menu" role="menu">
                            <button type="button" role="menuitem" disabled={isBroken} onClick={() => { setGalleryPreviewIndex(index); setGalleryMenuOpen(null); }}><ExternalLink size={15} aria-hidden="true" /> View full image</button>
                            <button type="button" role="menuitem" disabled={index === 0} onClick={() => { reorderGalleryImage(index, -1); setGalleryMenuOpen(null); }}><ArrowUp size={15} aria-hidden="true" /> Move up</button>
                            <button type="button" role="menuitem" disabled={index === form.gallery_images.length - 1} onClick={() => { reorderGalleryImage(index, 1); setGalleryMenuOpen(null); }}><ArrowDown size={15} aria-hidden="true" /> Move down</button>
                            <button type="button" role="menuitem" disabled={index === 0} onClick={() => { moveGalleryImageTo(index, 0); setGalleryMenuOpen(null); }}><ChevronsUp size={15} aria-hidden="true" /> Move first</button>
                            <button type="button" role="menuitem" disabled={index === form.gallery_images.length - 1} onClick={() => { moveGalleryImageTo(index, form.gallery_images.length - 1); setGalleryMenuOpen(null); }}><ChevronsDown size={15} aria-hidden="true" /> Move last</button>
                            <span className="cms-gallery-menu-divider" aria-hidden="true" />
                            <button type="button" role="menuitem" className="danger" onClick={() => { removeGalleryImage(index); setGalleryMenuOpen(null); }}>Remove from article</button>
                          </div>}
                        </div>
                      </div>
                    </div>
                  </article>;
                })}
              </div> : <div className="cms-gallery-empty"><Images size={24} aria-hidden="true" /><p>No gallery images yet</p></div>}
            </div>
            {newsMediaUpload && <p role="status">Uploading {({ featured: 'the featured image', gallery: 'gallery images', content: 'article media' })[newsMediaUpload]}…</p>}
            {newsMediaError && <p className="media-folder-message" role="alert">{newsMediaError}</p>}
            {galleryLibraryOpen && <MediaFolderPicker title="Select gallery images" multiple
              attached={(form.gallery_images || []).map(image => image.storage_path)}
              onClose={() => setGalleryLibraryOpen(false)} onSelect={addSelectedMediaToGallery} />}
            {contentLibraryOpen && <MediaFolderPicker title="Choose article media" multiple kind="all"
              onClose={() => setContentLibraryOpen(false)} onSelect={addSelectedMediaToContent} />}
            {galleryPreviewIndex !== null && <ImageLightbox images={(form.gallery_images || []).map((image, index) => ({ ...image, url: galleryImageUrl(image), alt: image.alt || `Gallery image ${index + 1}` }))} currentIndex={galleryPreviewIndex} articleTitle={form.title || 'Article gallery'} onClose={() => setGalleryPreviewIndex(null)} onPrevious={() => setGalleryPreviewIndex(current => (current - 1 + (form.gallery_images || []).length) % (form.gallery_images || []).length)} onNext={() => setGalleryPreviewIndex(current => (current + 1) % (form.gallery_images || []).length)} />}
            </fieldset>}
            <div className="cms-editor-actions">
              {autosaveState === 'conflict' && <small className="cms-autosave-help">This draft changed in another window. Reload the News list before continuing.</small>}
              <button type="submit" disabled={saving || Boolean(newsMediaUpload)} aria-busy={saving}>
                {saving ? "Saving…" : form.status === "published" ? "Publish changes" : "Save draft"}
              </button>
            </div>
          </form>
        )}
        {tab === "categories" && (
          <Categories token={token} categories={categories} reload={load} categoryLoad={categoryLoad} />
        )}
        {tab === "media" && (
          <section aria-labelledby="media-library-title" className="media-library">
            <div className="cms-title"><h1 id="media-library-title">Media Library</h1></div>
            <MediaFolderBrowser onBrowse={setMedia} revision={mediaFolderRevision} kind="all" onDelete={(ids, trigger) => {
              mediaDeleteTriggerRef.current = trigger;
              askConfirm('Delete selected media?', 'These files will be permanently removed from media storage.', () => deleteMediaRequest(ids), { confirmLabel: 'Delete permanently' });
            }} renderActions={item => <>
              <button type="button" onClick={event => { mediaTriggerRef.current = event.currentTarget; setMediaDetails(item); }}>Details</button>
              {item.preview_url && <a href={item.preview_url} target="_blank" rel="noreferrer">Open preview</a>}
              {item.preview_url && <button type="button" onClick={() => copyMediaUrl(item)}>Copy preview URL</button>}
              <button type="button" onClick={event => {
                mediaDeleteTriggerRef.current = event.currentTarget;
                askConfirm('Delete media?', 'This file will be permanently removed from media storage.', () => deleteMediaRequest([item.id]), { confirmLabel: 'Delete permanently' });
              }}>Delete</button>
            </>} />
            {mediaDetails && <ModalDialog label="Media details" returnFocusRef={mediaTriggerRef} onClose={() => setMediaDetails(null)}>
              <section className="app-modal"><h2>{mediaDetails.original_filename}</h2>
                <p>{formatMediaType(mediaDetails.content_type)} {formatFileSize(mediaDetails.file_size)}</p>
                <p>{mediaDetails.storage_path}</p>
                {mediaDetails.preview_url && <a href={mediaDetails.preview_url} target="_blank" rel="noreferrer" download={mediaDetails.original_filename}>Download file</a>}
              </section>
            </ModalDialog>}
          </section>
        )}
        {tab === "officials" && (
          <OfficialsSelectorEditor
            token={token}
            value={officials}
            onSaved={(value) => {
              setOfficials(value);
              setNotice("Officials updated.");
            }}
          />
        )}
        {tab === "barangays" && (
          <BarangaysEditor
            token={token}
            value={barangayRecords}
            canGenerate={can('ai.content.generate')}
            canTranslate={can('ai.content.translate')}
            onSaved={(value, message) => {
              setBarangayRecords(value);
              setNotice(message || "Barangay information updated successfully.");
            }}
          />
        )}
        {tab === "settings" && (
          <Settings
            category={routeState?.category || 'general'}
            settings={settings}
            settingsLoading={settingsLoading}
            settingsError={settingsError}
            onRetry={() => setSettingsAttempt(attempt => attempt + 1)}
            setSettings={setSettings}
            toastPosition={toastPosition}
            toastDuration={toastDuration}
          />
        )}
        {tab === 'integrations' && <AdminIntegrations permissions={user.permissions || []} />}
        {tab === 'municipal-data' && <AdminMunicipalData canManageSources={can('municipal_data.sources.manage')} canSync={can('municipal_data.sync')} canPublish={can('municipal_data.publish')} />}
{tab === "ai" && <AdminAiManagement canManage={can('ai.management.update')} canManageKnowledge={can('ai.knowledge.manage')} canConfigureSecret={can('settings.secrets.edit')} />}
        {tab === "privacy" && <AdminPrivacyRequests onNotice={setNotice} />}
        {confirmDialog?.kind === 'media-references' && (
          <MediaReferencesDialog
            dialog={confirmDialog}
            onClose={() => setConfirmDialog(null)}
            onOpenReference={(reference) => {
              setConfirmDialog(null);
              if (reference.content_type === 'news') {
                // The Media Library does not load articles, so fetch this one.
                api(`/api/admin/news/${encodeURIComponent(reference.content_id)}`, token, { force: true })
                  .then(article => openEditor(article))
                  .catch(error => setNotice(error.message || 'This content could not be opened.', 'error'));
              } else if (reference.content_type === 'destination') {
                selectTab('discover');
              }
            }}
          />
        )}
        {confirmDialog && confirmDialog.kind !== 'media-references' && (
          <ConfirmationDialog
            title={confirmDialog.title}
            description={confirmDialog.message}
            details={confirmDialog.references}
            confirmLabel={confirmDialog.confirmLabel || 'Delete'}
            themeClass="cms admin-portal"
            backdropClass="app-modal-backdrop"
            onClose={() => setConfirmDialog(null)}
            onConfirm={() => confirmDialog.action()}
          />
        )}
        </div>
      </section>
    </main>
  );
}
function MediaReferencesDialog({ dialog, onClose, onOpenReference }) {
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const restoreFocusRef = useRef(true);
  const [expandedMedia, setExpandedMedia] = useState(() =>
    new Set((dialog.mediaItems || []).length <= 2 ? dialog.mediaItems.map(item => item.id) : dialog.mediaItems.slice(0, 1).map(item => item.id))
  );
  const protectedCount = dialog.mediaItems?.length || 0;
  const roleCount = item => item.references.reduce((total, reference) => total + Math.max(reference.roles?.length || 0, 1), 0);
  const contentTypeLabel = {
    news: 'News',
    destination: 'Discover Getafe',
    barangay: 'Barangay',
    official: 'Government officials',
    page: 'CMS page',
    other: 'Other content',
  };

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      if (restoreFocusRef.current) dialog.returnFocus?.focus?.();
    };
  }, [dialog]);

  const close = () => onClose();
  const openReference = reference => {
    restoreFocusRef.current = false;
    onOpenReference(reference);
  };
  const trapFocus = event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...dialogRef.current.querySelectorAll('button:not(:disabled), [href], [tabindex]:not([tabindex="-1"])')];
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };
  const summary = dialog.deletedCount
    ? `${dialog.selectedCount} selected · ${dialog.deletedCount} deleted · ${protectedCount} protected`
    : `${protectedCount === 1 ? '1 media item is' : `${protectedCount} media items are`} protected because ${protectedCount === 1 ? 'it is' : 'they are'} currently in use.`;

  return <div className="app-modal-backdrop media-reference-backdrop">
    <section
      ref={dialogRef}
      className="app-modal media-reference-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="media-reference-dialog-title"
      aria-describedby="media-reference-dialog-description"
      onKeyDown={trapFocus}
    >
      <header className="media-reference-dialog-header">
        <div>
          <h2 id="media-reference-dialog-title">{dialog.title}</h2>
          <p id="media-reference-dialog-description">{dialog.message}</p>
        </div>
        <button ref={closeButtonRef} type="button" className="media-reference-dialog-close" aria-label="Close" onClick={close} data-icon-button="ghost"><X size={20} aria-hidden="true" /></button>
      </header>
      <div className="media-reference-dialog-body">
        <p className="media-reference-summary" role="status">{summary}</p>
        <div className="media-reference-groups">
          {dialog.mediaItems.map(item => {
            const expanded = expandedMedia.has(item.id);
            const uses = roleCount(item);
            return <section className="media-reference-group" key={item.id}>
              <button
                type="button"
                className="media-reference-group-toggle"
                aria-expanded={expanded}
                aria-controls={`media-reference-group-${item.id}`}
                onClick={() => setExpandedMedia(current => {
                  const next = new Set(current);
                  if (next.has(item.id)) next.delete(item.id); else next.add(item.id);
                  return next;
                })}
              >
                <span className="media-reference-thumbnail" aria-hidden="true">{item.previewUrl ? <img src={item.previewUrl} alt="" /> : <ImageOff size={17} />}</span>
                <span className="media-reference-group-copy"><strong title={item.filename}>{item.filename}</strong>{item.storageFilename && <small title={item.storageFilename}>{item.storageFilename}</small>}<em>Used in {uses} {uses === 1 ? 'place' : 'places'}</em></span>
                <ChevronDown className={expanded ? 'is-expanded' : ''} size={18} aria-hidden="true" />
              </button>
              {expanded && <div className="media-reference-items" id={`media-reference-group-${item.id}`}>
                {item.references.map((reference, referenceIndex) => {
                  const canOpen = ['news', 'destination'].includes(reference.content_type) && reference.content_id;
                  return <article className="media-reference-item" key={`${item.id}-${reference.content_type}-${reference.content_id || reference.title}-${referenceIndex}`}>
                    <small>{contentTypeLabel[reference.content_type] || contentTypeLabel.other}</small>
                    {canOpen
                      ? <button type="button" className="media-reference-content-link" onClick={() => openReference(reference)}>{reference.title}<ExternalLink size={14} aria-hidden="true" /></button>
                      : <strong>{reference.title}</strong>}
                    <span>{(reference.roles || ['Media reference']).join(' · ')}</span>
                  </article>;
                })}
              </div>}
            </section>;
          })}
        </div>
      </div>
      <footer className="media-reference-dialog-footer"><button type="button" onClick={close}>Close</button></footer>
    </section>
  </div>;
}

function downloadContent(articles, format, locations) {
  const records = articles.map(article => ({
    ID: article.id,
    Title: article.title || '',
    Slug: article.slug || '',
    Type: article.content_type || 'news',
    Status: article.status,
    Published: article.published_at || '',
    'Last updated': article.updated_at || '',
    'Event start': article.event_start_at || '',
    'Event end': article.event_end_at || '',
    'Display locations': locations(article),
    Important: Boolean(article.is_important),
    Excerpt: article.excerpt || '',
  }));
  let blob;
  if (format === 'json') {
    blob = new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' });
  } else {
    const csvCell = value => {
      const text = String(value ?? '');
      const safe = /^\s*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
      return '"' + safe.replaceAll('"', '""') + '"';
    };
    const lines = [Object.keys(records[0]), ...records.map(Object.values)];
    blob = new Blob(['\uFEFF', lines.map(row => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'getafe-selected-content.' + format;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ArticleTable({
  articles,
  edit,
  remove,
  selected,
  setSelected,
  onBulkAction,
  filters,
  onFiltersChange,
  readOnly = false,
}) {
  const locations = (article) => [article.content_type === 'resolution' && 'SB Resolutions', article.show_in_news && 'News', article.show_in_upcoming && 'Upcoming', article.show_in_events && 'Events', article.show_on_homepage && 'Homepage'].filter(Boolean).join(', ') || 'Hidden';
  const updateFilter = (key, value) => {
    const setter = onFiltersChange || (() => {});
    setter({ ...(filters || {}), [key]: value });
  };
  const hasFilters = Object.values(filters || {}).some(Boolean);
  const displayDate = (value) => value ? new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value)) : '—';
  const filteredArticles = articles.filter((article) => {
    const schedule = article.event_start_at ? new Date(article.event_end_at || article.event_start_at) : null;
    if (filters?.type && article.content_type !== filters.type) return false;
    if (filters?.status && article.status !== filters.status) return false;
    if (filters?.temporal === 'upcoming' && (!schedule || schedule < new Date())) return false;
    if (filters?.temporal === 'past' && (!schedule || schedule >= new Date())) return false;
    const locationField = { news: 'show_in_news', upcoming: 'show_in_upcoming', events: 'show_in_events', homepage: 'show_on_homepage' }[filters?.display] || filters?.display;
    if (filters?.display && (filters.display === 'resolutions' ? article.content_type !== 'resolution' : !article[locationField])) return false;
    if (filters?.day && manilaDay(article.published_at) !== filters.day) return false;
    return true;
  });
  const visibleIds = filteredArticles.map((a) => a.id);
  const allSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selected.includes(id));
  const toggle = (id) =>
    setSelected((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
  const selectedRows = filteredArticles.filter(article => selected.includes(article.id));
  const selectedIds = selectedRows.map(article => article.id);
  const [exportFormat, setExportFormat] = useState('csv');
  const toggleAll = () => setSelected(allSelected ? [] : visibleIds);
  const changeSelection = (choice) => {
    if (choice === 'invert') setSelected(visibleIds.filter(id => !selected.includes(id)));
    else if (choice === 'all') setSelected(visibleIds);
    else setSelected(filteredArticles.filter(article => article.status === choice).map(article => article.id));
  };
  return (
    <div className="cms-table cms-content-table" role="region" aria-label="Municipal content list" tabIndex={0}>
      <div className="cms-content-filters" aria-label="Filter content"><input type="search" aria-label="Search content" maxLength={120} placeholder="Search titles and content" value={filters?.search || ''} onChange={event => updateFilter('search', event.target.value)} /><select aria-label="Filter by content type" value={filters?.type || ''} onChange={e => updateFilter('type', e.target.value)}><option value="">All types</option><option value="news">News</option><option value="event">Events</option><option value="meeting">Meetings</option><option value="resolution">SB Resolutions</option></select><select aria-label="Filter by status" value={filters?.status || ''} onChange={e => updateFilter('status', e.target.value)}><option value="">All statuses</option><option value="published">Published</option><option value="draft">Draft</option></select><select aria-label="Filter by schedule" value={filters?.temporal || ''} onChange={e => updateFilter('temporal', e.target.value)}><option value="">Any date</option><option value="upcoming">Upcoming</option><option value="past">Past</option></select><select aria-label="Filter by display location" value={filters?.display || ''} onChange={e => updateFilter('display', e.target.value)}><option value="">All locations</option><option value="news">News page</option><option value="resolutions">SB Resolutions</option><option value="upcoming">Upcoming</option><option value="events">Events page</option><option value="homepage">Homepage</option></select><input aria-label="Filter by published date" type="date" value={filters?.day || ''} onChange={e => updateFilter('day', e.target.value)} /></div>
      {!readOnly && selectedRows.length > 0 && <div className="bulk-toolbar visible content-bulk-toolbar" role="group" aria-label="Selected content actions">
        <strong role="status">{selectedRows.length} of {visibleIds.length} shown selected</strong>
        <div className="content-bulk-actions">
          <select aria-label="Export format" value={exportFormat} onChange={event => setExportFormat(event.target.value)}>
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
          </select>
          <button onClick={() => downloadContent(selectedRows, exportFormat, locations)}><Download size={16} aria-hidden="true" /> Export selected</button>
          <button className="bulk-primary" onClick={() => onBulkAction('published', selectedIds)}>Publish</button>
          <button className="bulk-secondary" onClick={() => onBulkAction('draft', selectedIds)}>Move to draft</button>
          <button className="danger" onClick={() => onBulkAction('delete', selectedIds)}>Delete</button>
        </div>
      </div>}
      <div role="table" aria-label="Municipal content"><div className="cms-table-head" role="row">
        <span role="columnheader">
          {!readOnly && <input
            type="checkbox"
            aria-label="Select all shown articles"
            ref={node => { if (node) node.indeterminate = selectedRows.length > 0 && !allSelected; }}
            checked={allSelected}
            onChange={toggleAll}
          />}
        </span>
        <span role="columnheader">Title</span>
        <span role="columnheader">Type</span>
        <span role="columnheader">Published</span>
        <span role="columnheader">Status</span>
        <span role="columnheader">Display locations</span>
        <span role="columnheader">Last updated</span>
        <span role="columnheader">Actions</span>
      </div>
      {!filteredArticles.length && <EmptyState title={hasFilters ? "No content matches these filters" : "No content published yet"} description={hasFilters ? "Adjust the filters to see other content." : "Use Add content to create news, an event or a meeting."}/>}
      {filteredArticles.map((a) => (
        <div className="cms-table-row" role="row" key={a.id}>
          <span role="cell">
            {!readOnly && <>
            <input
              type="checkbox"
              aria-label={`Select ${a.title}`}
              checked={selected.includes(a.id)}
              onChange={() => toggle(a.id)}
            />
            </>}
          </span>
          <strong role="cell">{a.title || 'Untitled draft'}{a.is_important && <span className="cms-important-badge">Important</span>}</strong>
          <span role="cell" className="content-type" data-label="Type">{a.content_type === 'resolution' ? 'SB Resolution' : a.content_type || 'news'}</span>
          <span role="cell" data-label="Published">{displayDate(a.published_at)}</span>
          <span role="cell" data-label="Status" className={`status ${a.status}`}>{a.status}</span>
          <span role="cell" data-label="Display locations" className="content-locations">{locations(a)}</span>
          <span role="cell" data-label="Last updated">{displayDate(a.updated_at)}</span>
          <span role="cell" className="row-actions">
            {!readOnly && <>
            <button className="row-action-edit" type="button" aria-label={`Edit ${a.title || 'Untitled draft'}`} onClick={() => edit(a)}>Edit</button>
            <button className="row-action-delete" type="button" aria-label={`Delete ${a.title || 'Untitled draft'}`} onClick={() => remove(a.id)}>Delete</button>
            </>}
          </span>
        </div>
      ))}</div>
    </div>
  );
}
function BarangaysEditor({ token, value, onSaved, canGenerate = false, canTranslate = false }) {
  const [form, setForm] = useState(value || []);
  const [selectedIndex, setSelectedIndex] = useState(null);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false), [openingEditor, setOpeningEditor] = useState(false);
  const [researchDataDraft, setResearchDataDraft] = useState({})
  const [populationRows, setPopulationRows] = useState([])
  const [activeEditorSection, setActiveEditorSection] = useState('general')
  const [geoFileStatus, setGeoFileStatus] = useState('')
  const [mediaLibraryOpen, setMediaLibraryOpen] = useState(false)
  const [mediaLibraryTarget, setMediaLibraryTarget] = useState('cover')
  const [editorGeoFeatures, setEditorGeoFeatures] = useState([])
  const [editorGeoFeatureIndex, setEditorGeoFeatureIndex] = useState(0)
  const [geoAiAnalysis, setGeoAiAnalysis] = useState(null)
  const [geoAiLoading, setGeoAiLoading] = useState(false)
  const [geoDraft, setGeoDraft] = useState({})
  const [editorDirty, setEditorDirty] = useState(false)
  const [geoImport, setGeoImport] = useState(null)
  const [showExistingBoundaryPreview, setShowExistingBoundaryPreview] = useState(false)
  const [geoImportError, setGeoImportError] = useState('')
  const [geoImportNotice, setGeoImportNotice] = useState('')
  const [boundaryAction, setBoundaryAction] = useState('')
  const [selectedBoundaryIds, setSelectedBoundaryIds] = useState([])
  const [bulkPublishOpen, setBulkPublishOpen] = useState(false)
  const [externalImages, setExternalImages] = useState([])
  const saveRef = useRef(false);
  const selectedOriginal = useRef(null);
  const selectedTriggerRef = useRef(null);
  const barangayContentRef = useRef(null);
  useEffect(() => {
    if (Array.isArray(value)) setForm(value);
  }, [value]);
  const runGeoAiAnalysis = (filename, features) => {
    setGeoAiAnalysis(null);
    if (!canGenerate) return;
    setGeoAiLoading(true);
    api('/api/admin/ai/geography/analyze', token, { method: 'POST', body: JSON.stringify({ filename, features: features.filter(item => !item.invalid && !item.duplicateGeometry).map(item => ({ properties: item.feature.properties || {}, geometryType: item.feature.geometry?.type })) }) })
      .then(setGeoAiAnalysis).catch(() => setGeoAiAnalysis({ summary: 'AI analysis is unavailable; deterministic validation and manual matching remain available.', recommendations: [], warnings: [] })).finally(() => setGeoAiLoading(false));
  };
  const loadGeoJsonFile = async file => {
    if (!file) return;
    setGeoImportError(''); setGeoImportNotice(''); setGeoImport(null);
    try {
      if (file.size > 6 * 1024 * 1024) throw new Error('Choose a GeoJSON file smaller than 6 MB.');
      const result = await readBarangayGeoJson(await readBoundaryFile(file), form);
      if (result.invalidCount === result.features.length) throw new Error(result.features.find(item => item.issue)?.issue || 'No valid Polygon or MultiPolygon features were found.');
      setGeoImport(result);
      runGeoAiAnalysis(file.name, result.features);
      setShowExistingBoundaryPreview(false);
    } catch (failure) { setGeoImportError(failure.message || 'This geographic file could not be read.'); }
  };
  const persistBarangay = async (record, patch) => {
    if (saveRef.current || uploading) return null;
    saveRef.current = true; setSaving(true); setError('');
    try {
      const result = await api(`/api/barangays/${encodeURIComponent(record.id)}`, token, { method: 'PATCH', body: JSON.stringify({ patch, version: record._version }) });
      const nextRecords = form.map(item => String(item.id) === String(result.id) ? result : item);
      setForm(nextRecords);
      onSaved(nextRecords);
      return result;
    } catch (failure) {
      setError(failure.message || 'Barangay changes could not be saved.');
      return null;
    } finally {
      saveRef.current = false;
      setSaving(false);
    }
  };
  const applyGeoJsonImport = async () => {
    if (!geoImport) return;
    const importedAt = new Date().toISOString();
    const boundaries = geoImport.features.filter(item => item.matched).map(item => ({ id: String(item.matched.id), geometry: item.feature.geometry, source: geoImport.fileName, sourceAttributes: item.feature.properties || {}, importedAt }));
    if (!boundaries.length) return;
    if (saveRef.current) return;
    saveRef.current = true; setSaving(true); setGeoImportError('');
    try {
      const versions = Object.fromEntries(boundaries.map(boundary => [boundary.id, form.find(item => String(item.id) === boundary.id)?._version]));
      const result = await api('/api/admin/barangays/boundary-drafts', token, { method: 'POST', body: JSON.stringify({ boundaries, versions }) });
      setForm(result); onSaved(result, 'Barangay boundary drafts saved for review.');
      setGeoImportNotice(`Saved ${boundaries.length} barangay boundaries as drafts. Published boundaries remain active until an administrator publishes a replacement.`);
    } catch (failure) { setGeoImportError(failure.message || 'Boundary drafts could not be saved. Your import is still available to retry.'); return; }
    finally { saveRef.current = false; setSaving(false); }
    setGeoImport(null);
  };
  const matchImportedFeature = (featureIndex, barangayId) => {
    setGeoImport(current => {
      if (!current) return current;
      const features = current.features.map((entry, index) => {
        if (index !== featureIndex) return entry;
        const matched = form.find(item => String(item.id) === String(barangayId)) || null;
        return { ...entry, matched, ambiguous: false, duplicate: false, issue: '' };
      });
      return { ...current, features, matchedCount: features.filter(entry => entry.matched).length, unmatchedCount: features.filter(entry => !entry.invalid && !entry.matched).length };
    });
  };
  const performBoundaryAction = async () => {
    const record = selectedOriginal.current;
    if (!record || !boundaryAction || saveRef.current) return;
    saveRef.current = true; setSaving(true); setError('');
    try {
      const action = boundaryAction;
      const endpoint = action === 'publish' ? 'boundary/publish' : 'boundary-draft/discard';
      const result = await api(`/api/admin/barangays/${encodeURIComponent(record.id)}/${endpoint}`, token, { method: 'POST', body: JSON.stringify({ version: record._version }) });
      const nextRecords = form.map(item => String(item.id) === String(result.id) ? result : item);
      setForm(nextRecords);
      onSaved(nextRecords, action === 'publish' ? 'Barangay boundary published successfully.' : 'Barangay boundary draft discarded.');
      selectedOriginal.current = null; setSelectedIndex(null); setEditorDirty(false); setBoundaryAction('');
    } finally { saveRef.current = false; setSaving(false); }
  };
  const publishSelectedBoundaries = async () => {
    const items = form.filter(item => selectedBoundaryIds.includes(String(item.id)) && item.researchData?.geographic?.draftBoundaryGeoJson).map(item => ({ id: String(item.id), version: item._version }));
    if (!items.length || saveRef.current) return;
    saveRef.current = true; setSaving(true); setError('');
    try {
      const records = await api('/api/admin/barangays/boundaries/publish', token, { method: 'POST', body: JSON.stringify({ items }) });
      setForm(records);
      onSaved(records, `Published ${items.length} barangay ${items.length === 1 ? 'boundary' : 'boundaries'}.`);
      setSelectedBoundaryIds([]);
      setBulkPublishOpen(false);
    } catch (failure) {
      setError(failure.message || 'The selected boundary drafts could not be published. Reload the draft list and try again.');
      setBulkPublishOpen(false);
    } finally { saveRef.current = false; setSaving(false); }
  };
  const openEditor = async (index, event) => {
    if (openingEditor || saving) return;
    selectedTriggerRef.current = event?.currentTarget || null;
    setOpeningEditor(true); setError('');
    try {
    const latest = await api('/api/admin/barangays', token, { force: true });
    setForm(latest);
    const recordId = form[index]?.id;
    const latestIndex = latest.findIndex(item => String(item.id) === String(recordId));
    if (latestIndex < 0) throw new Error('This barangay is no longer available. Refresh the directory and try again.');
    const record = latest[latestIndex];
    selectedOriginal.current = record;
    setEditorDirty(false);
    const researchData = record?.researchData || {}
    setResearchDataDraft(researchData);
    setPopulationRows(Array.isArray(researchData.philAtlas?.populationHistory) ? researchData.philAtlas.populationHistory : []);
    setActiveEditorSection('general');
    setGeoFileStatus('');
    setGeoDraft({ ...(researchData.geographic || {}), boundaryGeoJson: researchData.geographic?.draftBoundaryGeoJson || researchData.geographic?.boundaryGeoJson || null, source: researchData.geographic?.draftBoundarySource || researchData.geographic?.source || '', sourceAttributes: researchData.geographic?.draftBoundarySourceAttributes || researchData.geographic?.sourceAttributes || {}, coordinates: { ...(researchData.geographic?.coordinates || researchData.philAtlas?.coordinates || {}) } })
    setExternalImages(Array.isArray(researchData.images) ? researchData.images : [])
    setSelectedIndex(latestIndex);
    } catch (failure) { setError(failure.message || 'The latest barangay information could not be loaded.'); }
    finally { setOpeningEditor(false); }
  };
  const cancelEditor = () => {
    const original = selectedOriginal.current;
    if (selectedIndex !== null && original) {
      setForm((current) =>
        current.map((item, index) =>
          index === selectedIndex ? original : item,
        ),
      );
    }
    selectedOriginal.current = null;
    setEditorDirty(false);
    setSelectedIndex(null);
    setError("");
    requestAnimationFrame(() => selectedTriggerRef.current?.focus());
  };
  const saveEditorChanges = async event => {
    if (event && !event.currentTarget.form?.reportValidity()) return;
    if (selectedIndex !== null) {
      try {
        const parsed = structuredClone(researchDataDraft || {});
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
        const coordinates = geoDraft.coordinates || {}
        const hasCoordinates = coordinates.lat !== '' && coordinates.lat != null && coordinates.lng !== '' && coordinates.lng != null
        if (hasCoordinates && (!Number.isFinite(Number(coordinates.lat)) || Number(coordinates.lat) < -90 || Number(coordinates.lat) > 90 || !Number.isFinite(Number(coordinates.lng)) || Number(coordinates.lng) < -180 || Number(coordinates.lng) > 180)) {
          setError('Enter valid latitude and longitude values.');
          return;
        }
        if (geoDraft.status === 'verified' && (!hasCoordinates || !String(geoDraft.source || '').trim() || !String(geoDraft.lastVerifiedAt || '').trim())) {
          setError('Verified map data needs coordinates, a data source, and a last verification date.');
          return;
        }
        let boundaryGeoJson = geoDraft.boundaryGeoJson || null
        if (typeof boundaryGeoJson === 'string' && boundaryGeoJson.trim()) {
          try { boundaryGeoJson = JSON.parse(boundaryGeoJson) } catch { setError('Boundary data must be valid GeoJSON.'); return }
          if (!['Feature', 'FeatureCollection', 'Polygon', 'MultiPolygon'].includes(boundaryGeoJson.type)) { setError('Use a GeoJSON Feature, FeatureCollection, Polygon, or MultiPolygon.'); return }
        }
        const current = form[selectedIndex];
        const previousGeographic = current.researchData?.geographic || {};
        const previousEditorGeometry = previousGeographic.draftBoundaryGeoJson || previousGeographic.boundaryGeoJson || null;
        const boundaryChanged = JSON.stringify(boundaryGeoJson) !== JSON.stringify(previousEditorGeometry);
        const geographic = { ...previousGeographic, ...geoDraft, coordinates: hasCoordinates ? { lat: Number(coordinates.lat), lng: Number(coordinates.lng) } : null };
        const hasPublishedBoundary = Boolean(previousGeographic.boundaryGeoJson && previousGeographic.status === 'verified');
        if (previousGeographic.draftBoundaryGeoJson && boundaryChanged && !boundaryGeoJson) {
          delete geographic.draftBoundaryGeoJson; delete geographic.draftBoundarySource; delete geographic.draftBoundarySourceAttributes; delete geographic.draftBoundaryImportedAt;
        } else if (boundaryChanged && boundaryGeoJson) {
          geographic.draftBoundaryGeoJson = boundaryGeoJson;
          geographic.draftBoundarySource = String(geoDraft.source || '').trim();
          geographic.draftBoundarySourceAttributes = geoDraft.sourceAttributes || previousGeographic.draftBoundarySourceAttributes || {};
        } else if (previousGeographic.draftBoundaryGeoJson) {
          geographic.draftBoundaryGeoJson = previousGeographic.draftBoundaryGeoJson;
          geographic.draftBoundarySource = String(geoDraft.source || previousGeographic.draftBoundarySource || '').trim();
          geographic.draftBoundarySourceAttributes = geoDraft.sourceAttributes || previousGeographic.draftBoundarySourceAttributes || {};
        }
        geographic.boundaryGeoJson = previousGeographic.boundaryGeoJson;
        geographic.status = hasPublishedBoundary ? 'verified' : (previousGeographic.draftBoundaryGeoJson || (boundaryChanged && boundaryGeoJson) ? 'draft' : (geoDraft.status || previousGeographic.status || 'draft'));
        if (geoDraft.status === 'verified' && !hasPublishedBoundary && !previousGeographic.draftBoundaryGeoJson && !boundaryChanged) {
          geographic.status = 'verified';
          geographic.lastVerifiedAt = geoDraft.lastVerifiedAt || new Date().toISOString().slice(0, 10);
        }
        if (!geographic.boundaryGeoJson) delete geographic.boundaryGeoJson;
        parsed.geographic = geographic;
        parsed.philAtlas = { ...(parsed.philAtlas || {}), populationHistory: populationRows };
        const images = externalImages.filter(image => String(image.url || '').trim())
        if (images.some(image => !String(image.alt || '').trim() || !String(image.sourceLabel || '').trim() || !String(image.sourceUrl || '').trim())) {
          setError('Each photo needs alt text, a source name, and a source page URL.');
          return;
        }
        parsed.images = images
        const next = { ...current, researchData: parsed, cover_image: current.cover_image_path || current.cover_image || '', captainPhoto: current.captainPhoto_path || current.captainPhoto || '' };
        const patch = {};
        for (const key of ['name','captain','captainPhoto','captainDetails','termStart','termEnd','population','description','more_information','coords','cover_image','cover_image_alt','researchData','ai_generation_id']) {
          if (JSON.stringify(next[key] ?? null) !== JSON.stringify(selectedOriginal.current?.[key] ?? null)) patch[key] = next[key];
        }
        if (!Object.keys(patch).length) {
          if (current.researchData?.geographic?.draftBoundaryGeoJson) {
            setEditorDirty(false);
            setGeoDraft(currentDraft => ({ ...currentDraft, status: current.researchData?.geographic?.status || 'draft' }));
            setGeoFileStatus('This only previews the current published boundary. Use Publish boundary below to make the saved draft public.');
            return;
          }
          selectedOriginal.current = null; setSelectedIndex(null); return;
        }
        const result = await persistBarangay(selectedOriginal.current, patch);
        if (!result) return;
        if (result.researchData?.geographic?.draftBoundaryGeoJson) {
          selectedOriginal.current = result;
          setEditorDirty(false);
          setGeoDraft(currentDraft => ({ ...currentDraft, status: result.researchData?.geographic?.status || 'draft' }));
          setGeoFileStatus('Profile changes saved. The boundary is still a draft; use Publish boundary below when ready to make it public.');
          return;
        }
      } catch (failure) {
        setError(failure.message || 'Barangay details could not be saved.');
        return;
      }
    }
    selectedOriginal.current = null;
    setSelectedIndex(null);
    setError("");
  };
  const update = (index, field, next) => {
    setEditorDirty(true);
    setForm((current) =>
      current.map((item, i) =>
        i === index ? { ...item, [field]: next } : item,
      ),
    );
  };
  const updateGeoDraft = updater => { setEditorDirty(true); setGeoDraft(updater); };
  const updateExternalImages = updater => { setEditorDirty(true); setExternalImages(updater); };
  const uploadHeroImage = async (event) => {
    const file = event.target.files?.[0];
    if (!file || selectedIndex === null) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
      return setError("Please choose a JPG, PNG, or WEBP image.");
    try {
      setUploading(true);
      setError("");
      const checksumSha256 = await checksumFile(file);
      const response = await apiFetch("/api/storage/upload-url", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: file.name,
          contentType: file.type,
          fileSize: file.size,
          checksumSha256,
          context: "media",
        }),
      });
      const uploadData = await response.json();
      if (!response.ok)
        throw new Error(uploadData?.error || "Could not prepare image upload.");
      if (uploadData.reused && uploadData.media) {
        update(selectedIndex, "cover_image", uploadData.media.storage_path || "");
        update(selectedIndex, "cover_image_path", uploadData.media.storage_path || "");
        update(selectedIndex, "cover_image_preview", uploadData.media.preview_url || "");
        return;
      }
      await putFile(uploadData.uploadUrl, file, () => {}).promise;
      const complete = await apiFetch("/api/media/complete", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storagePath: uploadData.storagePath,
          originalFilename: file.name,
          contentType: file.type,
          fileSize: file.size,
          checksumSha256,
          name: file.name,
        }),
      });
      const uploaded = await complete.json();
      if (!complete.ok)
        throw new Error(uploaded?.error || "Could not finish image upload.");
      update(
        selectedIndex,
        "cover_image",
        uploaded.storage_path || "",
      );
      update(selectedIndex, "cover_image_path", uploaded.storage_path || "");
      update(selectedIndex, "cover_image_preview", uploaded.preview_url || "");
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };
  const uploadCaptainPhoto = async (event) => {
    const file = event.target.files?.[0];
    if (!file || selectedIndex === null) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
      return setError("Please choose a JPG, PNG, or WEBP image.");
    try {
      setUploading(true);
      setError("");
      const checksumSha256 = await checksumFile(file);
      const response = await apiFetch("/api/storage/upload-url", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, contentType: file.type, fileSize: file.size, checksumSha256, context: "media" }),
      });
      const uploadData = await response.json();
      if (!response.ok) throw new Error(uploadData?.error || "Could not prepare the official photo upload.");
      if (uploadData.reused && uploadData.media) {
        update(selectedIndex, "captainPhoto", uploadData.media.storage_path || "");
        update(selectedIndex, "captainPhoto_path", uploadData.media.storage_path || "");
        update(selectedIndex, "captainPhoto_preview", uploadData.media.preview_url || "");
        return;
      }
      await putFile(uploadData.uploadUrl, file, () => {}).promise;
      const complete = await apiFetch("/api/media/complete", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storagePath: uploadData.storagePath, originalFilename: file.name, contentType: file.type, fileSize: file.size, checksumSha256, name: file.name }),
      });
      const uploaded = await complete.json();
      if (!complete.ok) throw new Error(uploaded?.error || "Could not finish the official photo upload.");
      update(selectedIndex, "captainPhoto", uploaded.storage_path || "");
      update(selectedIndex, "captainPhoto_path", uploaded.storage_path || "");
      update(selectedIndex, "captainPhoto_preview", uploaded.preview_url || "");
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };
  const fields = selectedIndex === null ? null : form[selectedIndex];
  const boundaryDraftRows = form.flatMap((item, index) => item.researchData?.geographic?.draftBoundaryGeoJson ? [{ item, index }] : []);
  const selectedBoundaryDraftIds = selectedBoundaryIds.filter(id => boundaryDraftRows.some(row => String(row.item.id) === id));
  const allBoundaryDraftsSelected = boundaryDraftRows.length > 0 && selectedBoundaryDraftIds.length === boundaryDraftRows.length;
  const sortedBarangays = form
    .map((item, index) => ({ item, index }))
    .sort((left, right) => String(left.item.name || '').localeCompare(String(right.item.name || ''), 'en', { sensitivity: 'base' }));
  const editFields = fields && (
    <div className="barangay-modal-fields">
      {activeEditorSection === 'general' && (canGenerate || canTranslate) && <AiContentStudio contentType={`Barangay ${fields.name || 'profile'}`} canGenerate={canGenerate} canTranslate={canTranslate} contentRef={barangayContentRef} form={{ title: fields.name || '', slug: '', excerpt: fields.description || '', content: fields.more_information || '' }} setForm={updateForm => { const before = { title: fields.name || '', slug: '', excerpt: fields.description || '', content: fields.more_information || '' }; const next = typeof updateForm === 'function' ? updateForm(before) : updateForm; update(selectedIndex, 'name', next.title); update(selectedIndex, 'description', next.excerpt); update(selectedIndex, 'more_information', next.content); if (next.ai_generation_id) update(selectedIndex, 'ai_generation_id', next.ai_generation_id) }} />}
      {activeEditorSection === 'general' && <>
      <div className="official-form-row">
        <label>
          Barangay name
          <input
            required
            value={fields.name || ""}
            onChange={(e) => update(selectedIndex, "name", e.target.value)}
          />
        </label>
        <label>PSGC code<input value={fields.psgcCode || researchDataDraft.psgcData?.psgcCode || ''} readOnly /></label>
      </div>
      </>}
      {activeEditorSection === 'officials' && <><label>Punong Barangay<input required value={fields.captain || ''} onChange={e => update(selectedIndex, 'captain', e.target.value)} /></label><div className="barangay-image-field">
        Official photo
        <small>{uploading ? "Uploading image…" : "JPG, PNG, or WEBP up to 5 MB. Shown on the public official profile."}</small>
        {(fields.captainPhoto_preview || fields.captainPhoto) && <img className="barangay-image-preview official-photo-preview" src={fields.captainPhoto_preview || fields.captainPhoto} alt={`Official portrait of ${fields.captain || 'the Punong Barangay'}`} />}
        <div className="barangay-image-actions">
          <label className="button-like">{fields.captainPhoto ? "Replace photo" : "Upload photo"}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadCaptainPhoto} disabled={uploading} /></label>
          {(fields.captainPhoto || fields.captainPhoto_path) && <button type="button" disabled={uploading} onClick={() => { update(selectedIndex, "captainPhoto", ""); update(selectedIndex, "captainPhoto_path", ""); update(selectedIndex, "captainPhoto_preview", ""); }}>Remove photo</button>}
        </div>
      </div><div className="official-form-row">
        <label>
          Term start
          <input
            type="date"
            value={fields.termStart || ""}
            onChange={(e) => update(selectedIndex, "termStart", e.target.value)}
          />
        </label>
        <label>
          Term end
          <input
            type="date"
            value={fields.termEnd || ""}
            onChange={(e) => update(selectedIndex, "termEnd", e.target.value)}
          />
        </label>
      </div><div className="official-form-row"><label>Office contact number<input type="tel" value={geoDraft.contactNumber || ''} onChange={e => updateGeoDraft(current => ({ ...current, contactNumber: e.target.value }))} /></label><label>Contact email<input type="email" value={geoDraft.contactEmail || ''} onChange={e => updateGeoDraft(current => ({ ...current, contactEmail: e.target.value }))} /></label></div><label>Office address<input value={geoDraft.address || ''} onChange={e => updateGeoDraft(current => ({ ...current, address: e.target.value }))} /></label><label>Official social media page<input type="url" value={geoDraft.socialMediaUrl || ''} onChange={e => updateGeoDraft(current => ({ ...current, socialMediaUrl: e.target.value }))} /></label></>}
      {activeEditorSection === 'demographics' && <div className="official-form-row">
        <label>
          Population
          <input
            type="number"
            min="0"
            value={fields.population ?? ""}
            onChange={(e) =>
              update(
                selectedIndex,
                "population",
                e.target.value === "" ? "" : Number(e.target.value),
              )
            }
          />
          <small>2020 Census of Population and Housing</small>
        </label>
      </div>}
      {activeEditorSection === 'demographics' && <>
        <p className="cms-muted">Population history rows retain their original source metadata. Any calculated rates below are estimates and do not replace official published values.</p>
        <div className="barangay-population-table-wrap"><table className="barangay-population-table"><thead><tr><th>Census year</th><th>Population</th><th>Annual growth rate</th><th>Data source</th><th>Source reference</th><th>Actions</th></tr></thead><tbody>{populationRows.map((row,index)=>{const previous=populationRows.filter(item=>Number(item.year)<Number(row.year)).sort((a,b)=>Number(b.year)-Number(a.year))[0];const estimate=previous&&Number(previous.population)>0&&Number(row.population)>0&&Number(row.year)>Number(previous.year)?(Math.pow(Number(row.population)/Number(previous.population),1/(Number(row.year)-Number(previous.year)))-1)*100:null;const change=(key,value)=>{setEditorDirty(true);setPopulationRows(current=>current.map((item,i)=>i===index?{...item,[key]:value}:item))};return <tr key={`census-${index}`}><td><input aria-label="Census year" type="number" value={row.year??''} onChange={e=>change('year',e.target.value===''?'':Number(e.target.value))}/></td><td><input aria-label="Population" type="number" min="0" value={row.population??''} onChange={e=>change('population',e.target.value===''?'':Number(e.target.value))}/></td><td><input aria-label="Official annual growth rate" type="number" step="0.01" value={row.annualGrowthRate??''} onChange={e=>change('annualGrowthRate',e.target.value===''?null:Number(e.target.value))}/>{estimate!==null&&<small>Estimate: {estimate.toFixed(2)}%</small>}</td><td><input aria-label="Data source" value={row.source||''} onChange={e=>change('source',e.target.value)}/></td><td><input aria-label="Source reference" value={row.sourceUrl||''} onChange={e=>change('sourceUrl',e.target.value)}/></td><td><button type="button" onClick={()=>{setEditorDirty(true);setPopulationRows(current=>current.filter((_,i)=>i!==index))}}>Remove</button></td></tr>})}</tbody></table></div>
        <button type="button" onClick={()=>{setEditorDirty(true);setPopulationRows(current=>[...current,{year:'',population:'',annualGrowthRate:null,source:'',sourceUrl:''}])}}>Add census record</button>
      </>}
      {activeEditorSection === 'general' && <label className="barangay-details-field">Short description<textarea value={fields.description || ''} onChange={e => update(selectedIndex, 'description', e.target.value)} placeholder={`About Barangay ${fields.name || ''}`} /></label>}
      {activeEditorSection === 'general' && <label className="barangay-details-field">
        More information
        <RichContentEditor editorRef={barangayContentRef} value={fields.more_information || ''} onChange={value => update(selectedIndex, 'more_information', value)} onBrowseLibrary={() => { setMediaLibraryTarget('overview'); setMediaLibraryOpen(true) }} />
        <small>
          This content appears on the barangay's dedicated public profile page.
        </small>
      </label>}
      {activeEditorSection === 'demographics' && <details className="barangay-advanced-source"><summary>Advanced source data (read-only)</summary><pre>{JSON.stringify(researchDataDraft, null, 2)}</pre></details>}
      {activeEditorSection === 'map' && <details className="barangay-advanced-source"><summary>Advanced coordinates</summary><div className="official-form-row">
        <label>
          Latitude
          <input
            type="number"
            step="any"
            value={fields.coords?.lat ?? ""}
            onChange={(e) =>
              update(selectedIndex, "coords", {
                ...(fields.coords || {}),
                lat: e.target.value,
              })
            }
          />
        </label>
        <label>
          Longitude
          <input
            type="number"
            step="any"
            value={fields.coords?.lng ?? ""}
            onChange={(e) =>
              update(selectedIndex, "coords", {
                ...(fields.coords || {}),
                lng: e.target.value,
              })
            }
          />
        </label>
      </div></details>}
      {activeEditorSection === 'map' && <fieldset className="barangay-map-admin-fields">
        <legend>Map &amp; Geographic Information</legend>
        <p className="cms-muted">Coordinates are shown publicly only when the location is verified. Use the published source coordinates until a barangay hall location has been confirmed.</p>
        <label className="barangay-geojson-dropzone" onDragOver={event=>event.preventDefault()} onDrop={async event=>{event.preventDefault();const file=event.dataTransfer.files?.[0];if(!file)return;try{setGeoFileStatus('Validating geographic data…');const result=await readBarangayGeoJson(await readBoundaryFile(file),form);const valid=result.features.filter(item=>!item.invalid&&!item.duplicateGeometry);if(!valid.length)throw new Error(result.features.find(item=>item.issue)?.issue||'No valid Polygon or MultiPolygon features were found.');setEditorGeoFeatures(valid);runGeoAiAnalysis(file.name,valid);setEditorGeoFeatureIndex(Math.max(0,valid.findIndex(item=>normalizeGeoName(item.name)===normalizeGeoName(fields.name))));setGeoFileStatus(`Ready for review · ${valid.length} valid feature(s) in ${file.name}`)}catch(failure){setGeoImportError(failure.message||'Could not process geographic file.');setGeoFileStatus('')}}}><span>Drop a .geojson, .json, .kml, or zipped Shapefile file, or choose a file</span><input type="file" accept=".geojson,.json,.kml,.zip,application/geo+json,application/json,application/vnd.google-earth.kml+xml,application/zip" onChange={async event=>{const file=event.target.files?.[0];event.target.value='';if(!file)return;try{setGeoFileStatus('Validating geographic data…');setGeoImportError('');const result=await readBarangayGeoJson(await readBoundaryFile(file),form);const valid=result.features.filter(item=>!item.invalid&&!item.duplicateGeometry);if(!valid.length)throw new Error('No valid Polygon or MultiPolygon features were found.');setEditorGeoFeatures(valid);runGeoAiAnalysis(file.name,valid);setEditorGeoFeatureIndex(Math.max(0,valid.findIndex(item=>normalizeGeoName(item.name)===normalizeGeoName(fields.name))));setGeoFileStatus(`Ready for review · ${valid.length} valid feature(s) in ${file.name}`)}catch(failure){setGeoImportError(failure.message||'Could not process geographic file.');setGeoFileStatus('')}}}/></label>
        {geoFileStatus&&<p role="status">{geoFileStatus}</p>}{(geoAiLoading||geoAiAnalysis)&&<aside className="barangay-geo-ai-summary" aria-live="polite"><strong>AI geographic suggestions · advisory only</strong>{geoAiLoading?<p>Analyzing source metadata…</p>:<><p>{geoAiAnalysis?.summary}</p>{geoAiAnalysis?.recommendations?.map((recommendation,index)=><p key={`editor-ai-${index}`}>{recommendation.possibleName||`Feature ${index+1}`}{recommendation.possiblePsgcCode&&` · possible code ${recommendation.possiblePsgcCode}`}{recommendation.warning&&` · ${recommendation.warning}`}</p>)}<small>Verify all suggestions against official records. AI cannot alter the boundary geometry.</small></>}</aside>}{geoImportError&&<p role="alert" className="cms-notice">{geoImportError}</p>}
        {editorGeoFeatures.length>0&&<><label>Feature to review<select value={editorGeoFeatureIndex} onChange={event=>setEditorGeoFeatureIndex(Number(event.target.value))}>{editorGeoFeatures.map((feature,index)=><option key={`${feature.name}-${index}`} value={index}>{feature.name||`Feature ${index+1}`}</option>)}</select></label><p className="cms-muted">Detected geometry: {editorGeoFeatures[editorGeoFeatureIndex]?.feature.geometry.type} · approximate area {((editorGeoFeatures[editorGeoFeatureIndex]?.areaSqm||0)/1000000).toFixed(2)} km². The selected shape remains a draft until separately published.{editorGeoFeatures[editorGeoFeatureIndex]?.overlaps?.length>0&&` Potential overlap with ${editorGeoFeatures[editorGeoFeatureIndex].overlaps.join(', ')}.`}</p><button type="button" onClick={()=>{const entry=editorGeoFeatures[editorGeoFeatureIndex];if(!entry||!validateGeoGeometry(entry.feature.geometry))return;updateGeoDraft(current=>({...current,boundaryGeoJson:entry.feature.geometry,source:current.source||'Imported geographic file',sourceAttributes:entry.feature.properties||{}}));setGeoFileStatus(`Selected ${entry.name||'feature'} as a draft. Save changes to persist it.`)}}>Use selected feature as boundary draft</button></>}
        <div className="barangay-geojson-map-preview" aria-label="Current and proposed barangay boundary preview"><Suspense fallback={<p>Loading boundary map…</p>}><BarangayDirectoryMap records={form.map((item,index)=>index===selectedIndex&&!showExistingBoundaryPreview&&geoDraft.boundaryGeoJson?{...item,researchData:{...(item.researchData||{}),geographic:{...(item.researchData?.geographic||{}),boundaryGeoJson:geoDraft.boundaryGeoJson,status:'verified',mapVisible:true}}}:item)} selectedId={String(fields.id)} onSelect={()=>{}} showPoints={false} showBoundaries municipalBoundary={null} showMunicipalBoundary={false}/></Suspense></div><div className="barangay-geojson-preview-tabs" role="group" aria-label="Choose which boundary to preview"><button type="button" aria-pressed={!showExistingBoundaryPreview} onClick={() => setShowExistingBoundaryPreview(false)}>Draft preview</button><button type="button" aria-pressed={showExistingBoundaryPreview} onClick={() => setShowExistingBoundaryPreview(true)}>Current published</button></div>
        <div className="official-form-row">
          <label>Latitude<input type="number" step="any" min="-90" max="90" value={geoDraft.coordinates?.lat ?? ''} onChange={event => updateGeoDraft(current => ({ ...current, coordinates: { ...current.coordinates, lat: event.target.value } }))} /></label>
          <label>Longitude<input type="number" step="any" min="-180" max="180" value={geoDraft.coordinates?.lng ?? ''} onChange={event => updateGeoDraft(current => ({ ...current, coordinates: { ...current.coordinates, lng: event.target.value } }))} /></label>
        </div>
        <Suspense fallback={<p className="cms-muted">Loading coordinate picker…</p>}><GeoCoordinatePicker value={geoDraft.coordinates} boundary={geoDraft.boundaryGeoJson} onChange={coordinates => updateGeoDraft(current => ({ ...current, coordinates }))} /></Suspense>
        <div className="official-form-row">
          <label>Classification<input value={geoDraft.classification || ''} onChange={event => updateGeoDraft(current => ({ ...current, classification: event.target.value }))} placeholder="Mainland or island, when verified" /></label>
          <label>Verification status<select value={geoDraft.status || 'draft'} onChange={event => updateGeoDraft(current => ({ ...current, status: event.target.value }))}><option value="draft">Draft</option><option value="verified">Verified</option></select><small>Verifying map details does not publish a saved boundary draft. Use Publish boundary below when you are ready.</small></label>
        </div>
        <div className="official-form-row">
          <label>Geographic data source<input value={geoDraft.source || ''} onChange={event => updateGeoDraft(current => ({ ...current, source: event.target.value }))} placeholder="Source organization or dataset" /></label>
          <label>Last verification date<input type="date" value={geoDraft.lastVerifiedAt || ''} onChange={event => updateGeoDraft(current => ({ ...current, lastVerifiedAt: event.target.value }))} /></label>
        </div>
        <div className="official-form-row">
          <label>Barangay hall address<input value={geoDraft.address || ''} onChange={event => updateGeoDraft(current => ({ ...current, address: event.target.value }))} /></label>
          <label>Contact number<input type="tel" value={geoDraft.contactNumber || ''} onChange={event => updateGeoDraft(current => ({ ...current, contactNumber: event.target.value }))} /></label>
        </div>
        <label><input type="checkbox" checked={geoDraft.mapVisible !== false} onChange={event => updateGeoDraft(current => ({ ...current, mapVisible: event.target.checked }))} /> Show verified coordinates on the public map</label>

        {geoDraft.sourceAttributes && <details className="barangay-geojson-source-attributes"><summary>View imported source attributes</summary><dl>{Object.entries(geoDraft.sourceAttributes).slice(0, 24).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{String(value ?? '—')}</dd></div>)}</dl></details>}
        {Array.isArray(geoDraft.boundaryHistory) && geoDraft.boundaryHistory.length > 0 && <details className="barangay-boundary-history"><summary>Previous published boundaries ({geoDraft.boundaryHistory.length})</summary><ul>{geoDraft.boundaryHistory.slice().reverse().map((version, index) => <li key={`${version.publishedAt || version.archivedAt}-${index}`}><span>{version.source || 'Unknown source'} · {version.publishedAt ? new Date(version.publishedAt).toLocaleDateString() : 'date unavailable'}</span><button type="button" disabled={saving || uploading} onClick={() => updateGeoDraft(current => ({ ...current, boundaryGeoJson: version.geometry, source: version.source || '', status: current.status === 'verified' ? 'draft' : current.status }))}>Restore as draft</button></li>)}</ul></details>}
        {geoDraft.draftBoundaryGeoJson && <div className="barangay-boundary-actions"><p>The preview tabs only change the map view. Save profile edits first, then publish the saved draft here to make it public.</p><button type="button" disabled={editorDirty || saving || uploading} onClick={() => setBoundaryAction('publish')}>Publish boundary</button><button type="button" disabled={editorDirty || saving || uploading} onClick={() => setBoundaryAction('discard')}>Discard boundary draft</button>{editorDirty && <small>Save or cancel your profile edits before managing the saved boundary draft.</small>}</div>}
      </fieldset>}
    </div>
  );
  return (
    <form className="cms-editor officials-editor barangays-editor" onSubmit={event => event.preventDefault()}>
      <section className="barangay-geojson-import" aria-labelledby="barangay-geojson-title">
        <div className="barangay-geojson-import-copy"><h2 id="barangay-geojson-title">Import barangay boundaries</h2><p>Drop GeoJSON, KML, or zipped Shapefile data, match features to barangays by PSGC code or name, review geometry checks and the map, and save drafts. Public boundaries remain active until an administrator explicitly publishes a replacement.</p></div>
        <label className="barangay-geojson-dropzone" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); loadGeoJsonFile(event.dataTransfer.files?.[0]) }}>
          <span>Drop a .geojson, .json, .kml, or zipped Shapefile file here, or choose a file</span>
          <input type="file" accept=".geojson,.json,.kml,.zip,application/geo+json,application/json,application/vnd.google-earth.kml+xml,application/zip" onChange={event => { loadGeoJsonFile(event.target.files?.[0]); event.target.value = '' }} />
        </label>
        {geoImportError && <p className="cms-notice" role="alert">{geoImportError}</p>}
        {geoImportNotice && <p className="cms-notice" role="status">{geoImportNotice}</p>}
        {boundaryDraftRows.length > 0 && <section className="barangay-boundary-review" aria-labelledby="barangay-boundary-review-title">
          <div className="barangay-boundary-review-head">
            <div><h3 id="barangay-boundary-review-title">Boundary drafts for review</h3><p>Review a boundary individually or publish a selected batch together.</p></div>
            <div className="barangay-boundary-review-tools">
              <label className="barangay-boundary-select-all"><input type="checkbox" checked={allBoundaryDraftsSelected} onChange={() => setSelectedBoundaryIds(allBoundaryDraftsSelected ? [] : boundaryDraftRows.map(row => String(row.item.id)))} /> Select all ({boundaryDraftRows.length})</label>
              <button type="button" disabled={!selectedBoundaryDraftIds.length || saving || uploading} onClick={() => setBulkPublishOpen(true)}>Publish selected ({selectedBoundaryDraftIds.length})</button>
            </div>
          </div>
          <ul>{boundaryDraftRows.map(({ item, index }) => {
            const geographic = item.researchData.geographic;
            const selected = selectedBoundaryDraftIds.includes(String(item.id));
            return <li key={item.id}>
              <label className="barangay-boundary-review-item"><input type="checkbox" checked={selected} onChange={() => setSelectedBoundaryIds(current => selected ? current.filter(id => id !== String(item.id)) : [...new Set([...current, String(item.id)])])} /><span><strong>{item.name}</strong><small>{geographic.boundaryGeoJson && geographic.status === 'verified' ? 'Proposed replacement · current boundary remains public' : 'Not yet published'}{geographic.draftBoundarySource ? ` · ${geographic.draftBoundarySource}` : ''}</small></span></label>
              <button type="button" onClick={event => openEditor(index, event)} disabled={openingEditor || saving}>Review boundary</button>
            </li>;
          })}</ul>
        </section>}
        {geoImport && <div className="barangay-geojson-preview" role="region" aria-label="GeoJSON import review">
          <div><strong>{geoImport.fileName}</strong><span>{geoImport.features.length} features · {geoImport.sourceCrs} · {geoImport.matchedCount} matched · {geoImport.unmatchedCount} unmatched · {geoImport.invalidCount} invalid/self-intersecting · {geoImport.duplicateCount} duplicates · {geoImport.features.filter(entry => entry.matched && entry.matched.researchData?.geographic?.boundaryGeoJson && entry.matched.researchData.geographic.status === 'verified').length} existing boundaries to replace</span></div>
          <p>Only matched valid features will be saved as drafts. Unpublished drafts do not change the public map.</p>
          {geoImport.overlapWarnings?.length>0&&<div className="barangay-geo-overlap-warning" role="status"><strong>Potential boundary overlaps detected</strong><ul>{geoImport.overlapWarnings.map((item,index)=><li key={`overlap-${index}`}>{item.featureName} overlaps {item.overlaps.join(', ')}</li>)}</ul><small>Spatial overlap checks flag possible issues for manual review and do not block draft import or publish.</small></div>}{geoImport.spatialCheckLimited&&<p className="cms-notice" role="status">The overlap scan reached its safety limit. Some feature pairs may not have been checked.</p>}
          {(geoAiLoading || geoAiAnalysis) && <aside className="barangay-geo-ai-summary" aria-live="polite"><strong>AI metadata suggestions · advisory only</strong>{geoAiLoading ? <p>Analyzing source attributes…</p> : <><p>{geoAiAnalysis?.summary}</p>{geoAiAnalysis?.warnings?.map((warning,index)=><small key={`geo-ai-warning-${index}`}>{warning}</small>)}{geoAiAnalysis?.recommendations?.length>0&&<ul>{geoAiAnalysis.recommendations.map((item,index)=><li key={`geo-ai-${index}`}>Feature {item.featureIndex+1}: {item.possibleName||'Uncertain name suggestion'}{item.possiblePsgcCode&&` · suggested code ${item.possiblePsgcCode}`} {item.warning&&`· ${item.warning}`}</li>)}</ul>}<small>AI suggestions are not verified data and never change geometry, codes, matching, or publication automatically.</small></>}</aside>}
          <div className="barangay-geojson-feature-list">{geoImport.features.map((entry, featureIndex) => {
            const taken = new Set(geoImport.features.filter((item, index) => index !== featureIndex && item.matched).map(item => String(item.matched.id)));
            const matches = entry.candidates?.length ? entry.candidates : form.filter(item => !taken.has(String(item.id)));
            return <div className="barangay-geojson-feature" key={`${entry.code}-${featureIndex}`}>
              <div><strong>{entry.name}</strong><small>{entry.invalid || entry.duplicate ? entry.issue : entry.matched ? `Matched to ${entry.matched.name}` : entry.ambiguous ? 'Ambiguous match — choose a barangay' : entry.issue || 'No automatic match — choose a barangay'}{entry.overlaps?.length>0&&` · potential overlap with ${entry.overlaps.join(', ')}`}{Number.isFinite(entry.areaSqm)&&` · approximate area ${(entry.areaSqm/1000000).toFixed(2)} km²`}</small></div>
              {!entry.invalid && !entry.duplicateGeometry && <label>Barangay match<select value={entry.matched?.id || ''} onChange={event => matchImportedFeature(featureIndex, event.target.value)}><option value="">Leave unmatched</option>{matches.map(item => <option key={item.id} value={item.id} disabled={taken.has(String(item.id))}>{item.name}</option>)}</select></label>}
            </div>;
          })}</div>
          {geoImport.matchedCount > 0 && <><div className="barangay-geojson-preview-tabs" role="group" aria-label="Choose boundary map preview"><button type="button" aria-pressed={!showExistingBoundaryPreview} onClick={() => setShowExistingBoundaryPreview(false)}>Proposed boundaries</button><button type="button" aria-pressed={showExistingBoundaryPreview} onClick={() => setShowExistingBoundaryPreview(true)}>Current published boundaries</button></div><div className="barangay-geojson-map-preview" aria-label={showExistingBoundaryPreview ? 'Map of currently published barangay boundaries' : 'Map preview of proposed barangay boundaries'}><Suspense fallback={<p>Loading boundary preview…</p>}><BarangayDirectoryMap key={showExistingBoundaryPreview ? 'existing' : 'proposed'} records={showExistingBoundaryPreview ? form : form.map(item => {
            const entry = geoImport.features.find(feature => String(feature.matched?.id) === String(item.id));
            return entry ? { ...item, researchData: { ...(item.researchData || {}), geographic: { ...(item.researchData?.geographic || {}), boundaryGeoJson: entry.feature.geometry, status: 'verified', mapVisible: true } } } : item;
          })} selectedId={null} onSelect={() => {}} showPoints={false} showBoundaries municipalBoundary={null} showMunicipalBoundary={false} /></Suspense></div></>}
          <details><summary>View source properties</summary>
            {geoImport.features.filter(feature => feature.matched).slice(0, 1).map(feature => <dl key={feature.code || feature.name}>{Object.entries(feature.feature.properties || {}).slice(0, 12).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{String(value ?? '—')}</dd></div>)}</dl>)}
          </details>
          <div className="barangay-geojson-preview-actions"><button type="button" disabled={saving} onClick={() => { setGeoImport(null); setGeoImportError('') }}>Cancel</button><button type="button" disabled={saving || !geoImport.matchedCount} onClick={applyGeoJsonImport}>{saving ? 'Saving changes…' : 'Save boundaries as draft'}</button></div>
        </div>}
      </section>
      {sortedBarangays.length ? <div className="barangay-selector" role="group" aria-label="Select a barangay to edit">
      {sortedBarangays.map(({ item, index }) => (
          <button
            type="button"
            key={item.id || index}
            onClick={event => openEditor(index, event)}
            disabled={openingEditor || saving}
            aria-label={`Edit ${item.name}${item.captain ? `, Punong Barangay ${item.captain}` : ', no captain assigned'}`}
          >
            <span className="barangay-selector-copy">
              <span className="barangay-selector-name">{item.name}</span>
              <small className="barangay-selector-captain">{item.captain || "No captain assigned"}</small>
              <small className="barangay-selector-boundary">{item.researchData?.geographic?.draftBoundaryGeoJson ? (item.researchData.geographic.boundaryGeoJson ? 'Unpublished boundary changes' : 'Boundary draft') : item.researchData?.geographic?.boundaryGeoJson && item.researchData.geographic.status === 'verified' ? 'Boundary published' : 'No boundary'}</small>
            </span>
            <ChevronRight className="barangay-selector-chevron" size={18} aria-hidden="true" />
          </button>
        ))}
      </div> : <p className="barangay-empty-state" role="status">No barangays are available to edit.</p>}
      {error && selectedIndex === null && <p className="cms-notice" role="alert">{error}</p>}{openingEditor && <p role="status">Loading the latest barangay information…</p>}
      {selectedIndex !== null && (
        <ModalDialog portal={false} backdropClass="app-modal-backdrop" labelledBy="barangay-editor-title" returnFocusRef={selectedTriggerRef} busy={uploading || saving} isDirty={editorDirty} onClose={cancelEditor}>
          <div className="app-modal barangay-edit-modal">
            <div className="barangay-modal-heading">
              <div>
                <p className="news-category">EDIT BARANGAY</p>
                <h2 id="barangay-editor-title">{fields.name}</h2>
              </div>
            </div>
            <div className="barangay-editor-content">
            <nav className="barangay-editor-nav" aria-label="Barangay editor sections">
              {[['general','General information'],['officials','Officials & contacts'],['media','Media'],['demographics','Demographics'],['map','Map & boundaries']].map(([key,label])=><button type="button" key={key} className={activeEditorSection===key?'is-active':''} aria-current={activeEditorSection===key?'page':undefined} onClick={()=>setActiveEditorSection(key)}>{label}</button>)}
            </nav>
            <div className="barangay-editor-scroll">
            {activeEditorSection === 'media' && <>
            <div className="barangay-image-field">
              Barangay Cover Image
              <small>
                {uploading
                  ? "Uploading image…"
                  : "JPG, PNG, or WEBP up to 5 MB. This image appears at the top of the public barangay page."}
              </small>
              {fields.cover_image_preview || fields.cover_image ? (
                <img
                  className="barangay-image-preview"
                  src={fields.cover_image_preview || fields.cover_image}
                  alt={fields.cover_image_alt || `${fields.name} cover preview`}
                />
              ) : null}
              <div className="barangay-image-actions">
                <label className="button-like">{fields.cover_image ? "Replace" : "Upload / Select Image"}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadHeroImage} disabled={uploading} /></label><button type="button" onClick={()=>{setMediaLibraryTarget('cover');setMediaLibraryOpen(true)}}>Media Library</button>
                {fields.cover_image && <button type="button" onClick={() => { update(selectedIndex, "cover_image", ""); update(selectedIndex, "cover_image_path", ""); update(selectedIndex, "cover_image_preview", ""); update(selectedIndex, "cover_image_alt", ""); }}>Remove</button>}
              </div>
              <label>
                Alt text
                <input value={fields.cover_image_alt || ""} onChange={(event) => update(selectedIndex, "cover_image_alt", event.target.value)} placeholder={`Cover image of Barangay ${fields.name || ""}`} maxLength={255} />
              </label>
            </div>
            <section className="barangay-external-gallery-editor" aria-label="External barangay photo gallery">
              <div><strong>Overview photo slides</strong><small>Add externally hosted photos. Each photo and its credit are saved with this barangay record.</small></div>
              {(externalImages || []).map((image, imageIndex) => <fieldset key={`external-image-${imageIndex}`}><legend>Photo {imageIndex + 1}</legend><label>Image URL<input type="url" value={image.url || ''} onChange={event => updateExternalImages(current => current.map((item, index) => index === imageIndex ? { ...item, url: event.target.value } : item))} placeholder="https://example.org/photo.jpg" /></label><label>Alt text<input value={image.alt || ''} maxLength={255} onChange={event => updateExternalImages(current => current.map((item, index) => index === imageIndex ? { ...item, alt: event.target.value } : item))} placeholder="Describe the photo" /></label><label>Photo credit<input value={image.sourceLabel || ''} maxLength={160} onChange={event => updateExternalImages(current => current.map((item, index) => index === imageIndex ? { ...item, sourceLabel: event.target.value } : item))} placeholder="Photographer or website" /></label><label>Credit/source page URL<input type="url" value={image.sourceUrl || ''} onChange={event => updateExternalImages(current => current.map((item, index) => index === imageIndex ? { ...item, sourceUrl: event.target.value } : item))} placeholder="https://example.org/photo-page" /></label><label>Caption (optional)<input value={image.caption || ''} maxLength={500} onChange={event => updateExternalImages(current => current.map((item, index) => index === imageIndex ? { ...item, caption: event.target.value } : item))} placeholder="Short photo caption" /></label>{image.url&&<img className="barangay-image-preview" src={image.url} alt={image.alt||`Photo ${imageIndex+1} preview`} loading="lazy"/>}<div className="barangay-media-row-actions"><button type="button" aria-label={`Move photo ${imageIndex+1} up`} disabled={!imageIndex} onClick={()=>updateExternalImages(current=>{const next=[...current];[next[imageIndex-1],next[imageIndex]]=[next[imageIndex],next[imageIndex-1]];return next})}>Move up</button><button type="button" aria-label={`Move photo ${imageIndex+1} down`} disabled={imageIndex===externalImages.length-1} onClick={()=>updateExternalImages(current=>{const next=[...current];[next[imageIndex+1],next[imageIndex]]=[next[imageIndex],next[imageIndex+1]];return next})}>Move down</button><button type="button" onClick={() => updateExternalImages(current => current.filter((_, index) => index !== imageIndex))}>Remove photo</button></div></fieldset>)}
              <button type="button" onClick={() => updateExternalImages(current => [...current, { url: '', alt: '', caption: '', sourceLabel: '', sourceUrl: '' }])}>Add photo slide</button><button type="button" onClick={()=>{setMediaLibraryTarget('gallery');setMediaLibraryOpen(true)}}>Choose from Media Library</button>
            </section>
            </>}
            {editFields}
            {error && <p className="cms-notice" role="alert">{error}</p>}
            <p className="cms-muted">Changes are saved directly to this barangay record.</p>
            </div>
            {mediaLibraryOpen && <MediaFolderPicker title={mediaLibraryTarget==='cover'?'Choose barangay cover image':mediaLibraryTarget==='gallery'?'Choose overview photo':'Insert overview image'} multiple={mediaLibraryTarget==='gallery'} onClose={() => setMediaLibraryOpen(false)} onSelect={items => { if (!items?.length) return; if(mediaLibraryTarget==='overview') barangayContentRef.current?.chain?.().focus().insertContent({type:'image',attrs:{src:items[0].preview_url||items[0].url||'',alt:items[0].original_filename||'', 'data-news-media':items[0].id}}).run(); else if(mediaLibraryTarget==='gallery') updateExternalImages(current=>[...current,...items.map(item=>({url:item.preview_url||item.url||'',alt:item.original_filename||'',caption:'',sourceLabel:'Better Getafe Media Library',sourceUrl:item.url||item.preview_url||''}))]); else {const item=items[0];update(selectedIndex, 'cover_image', item.storage_path || item.url || ''); update(selectedIndex, 'cover_image_path', item.storage_path || ''); update(selectedIndex, 'cover_image_preview', item.preview_url || item.url || '');} setMediaLibraryOpen(false); }} />}
            <div className="app-modal-actions">
              <button type="button" disabled={saving || uploading} onClick={cancelEditor}>
                Cancel
              </button>
            <button type="button" disabled={!editorDirty || saving || uploading} onClick={saveEditorChanges}>
            {saving ? 'Saving changes…' : 'Save changes'}
          </button>
            </div>
            </div>
            </div>
          {boundaryAction && <ConfirmationDialog title={boundaryAction === 'publish' ? 'Publish boundary?' : 'Discard boundary draft?'} description={boundaryAction === 'publish' ? 'The reviewed draft will replace the public barangay boundary. The current published shape will be saved in the version history.' : 'This removes the draft. Any currently published boundary remains active.'} confirmLabel={boundaryAction === 'publish' ? 'Publish boundary' : 'Discard draft'} tone={boundaryAction === 'publish' ? 'primary' : 'danger'} busy={saving} onClose={() => setBoundaryAction('')} onConfirm={performBoundaryAction} />}
        </ModalDialog>
      )}
      {bulkPublishOpen && <ConfirmationDialog title={`Publish ${selectedBoundaryDraftIds.length} boundary ${selectedBoundaryDraftIds.length === 1 ? 'draft' : 'drafts'}?`} description="All selected barangay boundaries will be published together. If a draft changed or is invalid, none of the selected boundaries will be published." confirmLabel={`Publish ${selectedBoundaryDraftIds.length} selected`} tone="primary" busy={saving} onClose={() => setBulkPublishOpen(false)} onConfirm={publishSelectedBoundaries} />}
    </form>
  );
}

function OfficialsSelectorEditor({ token, value, onSaved }) {
  const fallback = {
    mayor: { name: "", role: "Municipal Mayor" },
    viceMayor: { name: "", role: "Municipal Vice-Mayor" },
    sbMembers: [],
    abcPresident: { name: "", role: "ABC President" },
    punongBarangays: [],
    deptHeads: [],
  };
  const directoryItems = Array.isArray(value?.directory?.items) ? value.directory.items : [];
  const directoryPeople = (predicate) => directoryItems.filter(predicate).map(item => ({
    name: item.name,
    role: item.role || item.position?.name || '',
    biography: item.biography || '',
    photo: item.photo || '',
    assignment_id: item.id,
    person_id: item.person_id,
    official_slug: item.slug,
    position_slug: item.position?.slug,
    jurisdiction_id: item.jurisdiction?.id || null,
    termStart: item.term?.start || '',
    termEnd: item.term?.end || '',
    serviceStart: item.term?.service?.start || '',
    serviceEnd: item.term?.service?.end || '',
    assumptionType: item.term?.assumption_type || 'unknown',
    electionYear: item.election?.year || null,
    verificationStatus: item.verification?.status || 'unlinked',
    election: item.election || null,
  }));
  const buildForm = source => {

    const fromDirectory = predicate => directoryPeople(predicate);
    return {
      ...fallback,
      ...(source || {}),
      sbMembers: Array.isArray(source?.sbMembers) && source.sbMembers.length
        ? source.sbMembers
        : fromDirectory(item => item.jurisdiction?.type === 'municipal' && item.position?.slug === 'sangguniang-bayan-member'),
      punongBarangays: Array.isArray(source?.punongBarangays) && source.punongBarangays.length
        ? source.punongBarangays
        : fromDirectory(item => item.jurisdiction?.type === 'barangay' && item.position?.slug === 'punong-barangay'),
      deptHeads: Array.isArray(source?.deptHeads) && source.deptHeads.length ? source.deptHeads : fallback.deptHeads,
    };
  };
  const [form, setForm] = useState(() => ({
    ...fallback,
    ...(value || {}),
    ...buildForm(value),
  }));
  useEffect(() => {
    if (value) setForm(buildForm(value));
  }, [value]);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false), [saved, setSaved] = useState(false);
  const saveRef = useRef(false);
  const [quality, setQuality] = useState(null);
  const [matches, setMatches] = useState(null);
  const [selectedMatch, setSelectedMatch] = useState("");
  const [matchBusy, setMatchBusy] = useState(false);
  const [matchMessage, setMatchMessage] = useState("");
  const [historyStart, setHistoryStart] = useState("");
  const [historyEnd, setHistoryEnd] = useState("");
  const [historyBusy, setHistoryBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api('/api/admin/officials/data-quality', token).then(result => { if (active) setQuality(result); }).catch(() => { if (active) setQuality(null); });
    return () => { active = false; };
  }, [token]);
  const roleOptions = [...new Set(directoryItems.map(item => item.role || item.position?.name).filter(Boolean))];
  const people = [
    { key: "mayor", index: null, label: "Mayor", person: form.mayor },
    {
      key: "viceMayor",
      index: null,
      label: "Vice-Mayor",
      person: form.viceMayor,
    },
    {
      key: "abcPresident",
      index: null,
      label: "ABC President",
      person: form.abcPresident,
    },
    ...(form.sbMembers || []).map((person, index) => ({
      key: "sbMembers",
      index,
      label: person.role || "SB Member",
      person,
    })),
    ...(form.punongBarangays || []).map((person, index) => ({
      key: "punongBarangays",
      index,
      label: person.role || "Punong Barangay",
      person,
    })),
    ...(form.deptHeads || []).map((person, index) => ({
      key: "deptHeads",
      index,
      label: person.role || "Department Head",
      person,
    })),
  ];
  const current = selected === null ? null : people[selected];
  const update = (field, next) =>
    setForm((state) => ({
      ...state,
      [current.key]:
        current.index === null
          ? { ...state[current.key], [field]: next }
          : state[current.key].map((item, index) =>
              index === current.index ? { ...item, [field]: next } : item,
            ),
    }));
  const uploadPhoto = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setUploading(true);
      const checksumSha256 = await checksumFile(file);
      const response = await apiFetch("/api/storage/upload-url", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: file.name,
          contentType: file.type,
          fileSize: file.size,
          checksumSha256,
          context: "media",
        }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data?.error || "Could not prepare image upload.");
      if (data.reused && data.media) {
        update("photo", data.media.storage_path || data.media.preview_url);
        return;
      }
      await putFile(data.uploadUrl, file, () => {}).promise;
      const complete = await apiFetch("/api/media/complete", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storagePath: data.storagePath,
          originalFilename: file.name,
          contentType: file.type,
          fileSize: file.size,
          checksumSha256,
          name: file.name,
        }),
      });
      const uploaded = await complete.json();
      if (!complete.ok)
        throw new Error(uploaded?.error || "Could not finish image upload.");
      update("photo", uploaded.storage_path || uploaded.preview_url);
    } catch (e) {
      setError(e.message);
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };
  const save = async (event) => {
    event.preventDefault();
    if (saveRef.current || uploading) return;
    const ownerForm = event.currentTarget.form || event.currentTarget;
    if (!ownerForm.reportValidity()) return;
    saveRef.current = true; setSaving(true); setSaved(false);
    try {
      const result = await api("/api/officials", token, {
        method: "PUT",
        body: JSON.stringify(form),
      });
      onSaved(result);
      setError(""); setSaved(true);
    } catch (e) {
      setError(e.message);
    } finally { saveRef.current = false; setSaving(false); }
  };
  const findElectionRecord = async () => {
    if (!current?.person) return;
    if (!current.person.electionYear) return setMatchMessage('Enter the election year before searching.');
    try {
      setMatchBusy(true); setMatchMessage(''); setSelectedMatch('');
      let person = current.person;
      if (!person.assignment_id) {
        setMatchMessage('Saving term details…');
        const saved = await api('/api/officials', token, { method: 'PUT', body: JSON.stringify(form) });
        setForm(saved);
        onSaved(saved);
        person = current.index === null ? saved[current.key] : saved[current.key]?.[current.index];
        if (!person?.assignment_id) throw new Error('The official could not be saved. Please try again.');
      }
      const result = await api(`/api/admin/official-assignments/${encodeURIComponent(person.assignment_id)}/matches?year=${encodeURIComponent(person.electionYear)}`, token);
      const clearWinnerMatches = (result.matches || []).filter(item => item.won && ['exact', 'strong'].includes(item.local_match_confidence));
      if (clearWinnerMatches.length === 1) {
        const winner = clearWinnerMatches[0];
        await api(`/api/admin/official-assignments/${encodeURIComponent(person.assignment_id)}/connect`, token, {
          method: 'POST',
          body: JSON.stringify({ person_id: winner.person_id, contest_id: winner.contest.id, year: winner.contest.year }),
        });
        update('verificationStatus', 'verified');
        update('election', { year: winner.contest.year, result: 'winner', party: winner.party, votes: winner.votes });
        setMatches(null);
        setMatchMessage('BetterGov election record automatically connected and verified.');
        api('/api/admin/officials/data-quality', token).then(setQuality).catch(() => {});
        return;
      }
      setMatches(result);
      setMatchMessage('');
      if (!result.matches?.length) setMatchMessage('No Getafe, Bohol candidates were found for this contest.');
    } catch (matchError) { setMatchMessage(matchError.message); }
    finally { setMatchBusy(false); }
  };
  const connectSelectedRecord = async () => {
    const record = matches?.matches?.find(item => `${item.person_id}:${item.contest.id}` === selectedMatch);
    if (!record || !current?.person?.assignment_id) return;
    try {
      setMatchBusy(true); setMatchMessage('');
      await api(`/api/admin/official-assignments/${encodeURIComponent(current.person.assignment_id)}/connect`, token, { method: 'POST', body: JSON.stringify({ person_id: record.person_id, contest_id: record.contest.id, year: record.contest.year }) });
      update('verificationStatus', 'verified');
      update('election', { year: record.contest.year, result: 'winner', party: record.party, votes: record.votes });
      setMatchMessage('BetterGov election record connected and verified.');
      setMatches(null);
      api('/api/admin/officials/data-quality', token).then(setQuality).catch(() => {});
    } catch (matchError) { setMatchMessage(matchError.message); }
    finally { setMatchBusy(false); }
  };
  const rejectSelectedRecord = async () => {
    const record = matches?.matches?.find(item => `${item.person_id}:${item.contest.id}` === selectedMatch);
    if (!record || !current?.person?.assignment_id) return;
    try {
      setMatchBusy(true); setMatchMessage('');
      await api(`/api/admin/official-assignments/${encodeURIComponent(current.person.assignment_id)}/reject`, token, { method: 'POST', body: JSON.stringify({ person_id: record.person_id, contest_id: record.contest.id, year: record.contest.year }) });
      update('verificationStatus', 'rejected');
      setMatchMessage('The possible match was rejected. No election data was published.');
      setMatches(null);
    } catch (matchError) { setMatchMessage(matchError.message); }
    finally { setMatchBusy(false); }
  };
  const refreshElectionRecord = async () => {
    if (!current?.person?.assignment_id) return;
    try {
      setMatchBusy(true); setMatchMessage('');
      const result = await api(`/api/admin/official-assignments/${encodeURIComponent(current.person.assignment_id)}/refresh`, token, { method: 'POST', body: '{}' });
      setMatchMessage(result.review_required ? 'Election data changed and has been flagged for review. The verified record was not replaced.' : 'Election data refreshed.');
    } catch (matchError) { setMatchMessage(matchError.message); }
    finally { setMatchBusy(false); }
  };
  const disconnectElectionRecord = async () => {
    if (!current?.person?.assignment_id) return;
    try {
      setMatchBusy(true); setMatchMessage('');
      await api(`/api/admin/official-assignments/${encodeURIComponent(current.person.assignment_id)}/disconnect`, token, { method: 'POST', body: '{}' });
      update('verificationStatus', 'unlinked'); update('election', null);
      setMatchMessage('BetterGov election record disconnected. Local profile and term details were kept.');
      api('/api/admin/officials/data-quality', token).then(setQuality).catch(() => {});
    } catch (matchError) { setMatchMessage(matchError.message); }
    finally { setMatchBusy(false); }
  };
  const createHistoricalTerm = async () => {
    if (!current?.person?.person_id || !current.person.position_slug) return setMatchMessage('Save this official first, then add a verified historical assignment.');
    try {
      setHistoryBusy(true); setMatchMessage('');
      await api('/api/admin/official-assignments', token, { method: 'POST', body: JSON.stringify({ personId: current.person.person_id, positionSlug: current.person.position_slug, jurisdictionType: current.person.position_slug === 'punong-barangay' ? 'barangay' : 'municipal', jurisdictionId: current.person.jurisdiction_id, termStart: historyStart, termEnd: historyEnd, assumptionType: current.person.assumptionType || 'unknown' }) });
      setHistoryStart(''); setHistoryEnd(''); setMatchMessage('Historical assignment created and retained in the public record.');
      api('/api/admin/officials/data-quality', token).then(setQuality).catch(() => {});
    } catch (historyError) { setMatchMessage(historyError.message); }
    finally { setHistoryBusy(false); }
  };
  return (
    <form className="cms-editor officials-editor" onSubmit={save}>
      <div className="cms-title">
        <div>
          <h1>Municipal Officials</h1>
          <p>Manage public profiles, verified terms of office, and reviewed election records.</p>
        </div>
      </div>
      {quality?.available && <section className="official-data-quality" aria-label="Officials data quality"><div><strong>{quality.municipal_officials}</strong><span>Municipal officials</span></div><div><strong>{quality.current}</strong><span>Current</span></div><div><strong>{quality.missing_term_dates}</strong><span>Missing term dates</span></div><div><strong>{quality.bettergov_connected}</strong><span>BetterGov connected</span></div><div><strong>{quality.unverified_matches + quality.review_required}</strong><span>Needs review</span></div><div><strong>{quality.historical_records}</strong><span>Historical records</span></div></section>}
      <div className="official-selector-grid">
        {people.map((item, index) => (
          <button
            type="button"
            key={`${item.key}-${item.index ?? "single"}`}
            onClick={() => setSelected(index)}
          >
            <span>{item.label}</span>
            <strong>{item.person?.name || "Unnamed official"}</strong>
            <small>
              {item.person?.biography
                ? "Biography added"
                : "Add biography and photo"}
            </small>
            <b>›</b>
          </button>
        ))}
      </div>
      {error && <p className="cms-notice" role="alert">{error}</p>}{saved && <p role="status">Changes saved.</p>}
      {current && (
        <ModalDialog portal={false} backdropClass="app-modal-backdrop" labelledBy="official-editor-title" busy={saving || uploading || matchBusy || historyBusy} onClose={() => setSelected(null)}>
          <div className="app-modal official-edit-modal">
            <div className="barangay-modal-heading">
              <div>
                <p className="news-category">EDIT OFFICIAL</p>
                <h2 id="official-editor-title">{current.person.name || "Unnamed official"}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                disabled={saving || uploading || matchBusy || historyBusy}
                aria-label="Close editor"
               data-icon-button="ghost">
                <X size={20} strokeWidth={2.4} aria-hidden="true" />
              </button>
            </div>
            {error && <Alert tone="danger">{error}</Alert>}{saved && <Alert tone="success">Changes saved.</Alert>}<div className="official-modal-fields">
              <label>
                Name
                <input
                  required
                  value={current.person.name || ""}
                  onChange={(e) => update("name", e.target.value)}
                />
              </label>
              <label>
                Role
                <select
                  required
                  value={current.person.role || ""}
                  onChange={(e) => update("role", e.target.value)}
                >
                  {!roleOptions.includes(current.person.role) &&
                    current.person.role && (
                      <option value={current.person.role}>
                        {current.person.role}
                      </option>
                    )}
                  {roleOptions.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Biography
                <textarea
                  rows="6"
                  value={current.person.biography || ""}
                  onChange={(e) => update("biography", e.target.value)}
                  placeholder="Biography and public profile information"
                />
              </label>
              <label>
                Profile image
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={uploadPhoto}
                  disabled={uploading}
                />
                <small>
                  {uploading
                    ? "Uploading image…"
                    : "Default profile SVG is used when no image is uploaded."}
                </small>
              </label>
              <fieldset className="official-term-fields">
                <legend>Term of office</legend>
                <div className="official-form-row"><label>Term start<input type="date" value={current.person.termStart || ''} onChange={e => update('termStart', e.target.value)} /></label><label>Term end<input type="date" value={current.person.termEnd || ''} onChange={e => update('termEnd', e.target.value)} /></label></div>
                <div className="official-form-row"><label>Actual service start <small>Only if different from the term</small><input type="date" value={current.person.serviceStart || ''} onChange={e => update('serviceStart', e.target.value)} /></label><label>Actual service end <small>Leave blank while serving</small><input type="date" value={current.person.serviceEnd || ''} onChange={e => update('serviceEnd', e.target.value)} /></label></div>
                <label>Assumed office through<select value={current.person.assumptionType || 'unknown'} onChange={e => update('assumptionType', e.target.value)}><option value="unknown">Not specified</option><option value="elected">Elected</option><option value="appointed">Appointed</option><option value="succession">Succession</option><option value="acting">Acting</option><option value="ex_officio">Ex officio</option></select></label>
              </fieldset>
              <fieldset className="official-term-fields">
                <legend>Election data</legend>
                <div className="official-form-row"><label>Election year<input type="number" min="1900" max="2200" value={current.person.electionYear || ''} onChange={e => update('electionYear', e.target.value === '' ? null : Number(e.target.value))} /></label><label>Election type<input value={current.person.electionType || ''} onChange={e => update('electionType', e.target.value)} placeholder="Regular local election" /></label></div>
                {current.person.election?.result === 'winner' ? <p className="official-link-status">BetterGov ✓ Connected · administrator verified</p> : <p className="official-link-status">No BetterGov record connected.</p>}
                <div className="official-election-actions"><button type="button" onClick={findElectionRecord} disabled={matchBusy}>{matchBusy ? 'Working…' : 'Find election record'}</button>{current.person.election?.result === 'winner' && <><button type="button" onClick={refreshElectionRecord} disabled={matchBusy}>Refresh data</button><button type="button" onClick={disconnectElectionRecord} disabled={matchBusy}>Disconnect</button></>}</div>
                {matches?.matches?.length > 0 && <div className="official-match-list"><strong>Possible matches</strong>{matches.matches.map(record => <label key={`${record.person_id}:${record.contest.id}`} className={record.won ? '' : 'not-winner'}><input type="radio" name="bettergov-match" value={`${record.person_id}:${record.contest.id}`} checked={selectedMatch === `${record.person_id}:${record.contest.id}`} onChange={e => setSelectedMatch(e.target.value)} /><span><b>{record.display_name}</b><small>{record.contest.position} · {record.contest.city}, {record.contest.province} · {record.contest.year} · {record.won ? 'Winner' : 'Did not win — cannot connect'}</small></span></label>)}<div className="official-election-actions"><button type="button" onClick={connectSelectedRecord} disabled={!selectedMatch || !matches.matches.find(item => `${item.person_id}:${item.contest.id}` === selectedMatch)?.won || matchBusy}>Connect selected winner</button><button type="button" onClick={rejectSelectedRecord} disabled={!selectedMatch || matchBusy}>Reject selected match</button></div></div>}
                {matchMessage && <p className="cms-notice">{matchMessage}</p>}
              </fieldset>
              <fieldset className="official-term-fields">
                <legend>Add a previous term</legend>
                <p className="official-link-status">Create a completed, verified historical assignment for this same person. It does not replace the current profile.</p>
                <div className="official-form-row"><label>Term start<input type="date" value={historyStart} onChange={event => setHistoryStart(event.target.value)} /></label><label>Term end<input type="date" value={historyEnd} onChange={event => setHistoryEnd(event.target.value)} /></label></div>
                <button type="button" onClick={createHistoricalTerm} disabled={historyBusy || !historyStart || !historyEnd}>{historyBusy ? 'Creating…' : 'Add previous term'}</button>
              </fieldset>
            </div>
            <div className="app-modal-actions">
              <button type="button" disabled={saving || uploading || matchBusy || historyBusy} onClick={save}>
                {saving ? "Saving…" : "Save changes"}
              </button>
            </div>
          </div>
        </ModalDialog>
      )}
    </form>
  );
}

function Categories({ token, categories, reload, categoryLoad }) {
  const [name, setName] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [selected, setSelected] = useState(null);
  const inFlight = useRef(false);
  const add = async event => {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(''); setNotice('');
    try { await api('/api/categories', token, { method: 'POST', body: JSON.stringify({ name }) }); setName(''); reload(); setNotice('Category added.'); }
    catch (error) { setError(error.message); }
    finally { inFlight.current = false; setBusy(false); }
  };
  const remove = async () => {
    if (inFlight.current || !selected) return;
    inFlight.current = true; setBusy(true); setError(''); setNotice('');
    try { await api(`/api/categories/${selected.id}`, token, { method: 'DELETE' }); reload(); setSelected(null); setNotice('Category deleted.'); }
    catch (error) { setError(error.message); }
    finally { inFlight.current = false; setBusy(false); }
  };
  return <>
    <PageHeader title="Categories"/>
    {categoryLoad.loading && <p role="status">Loading categories…</p>}
    {categoryLoad.error && <div className="ui-page-actions">
      <p role="alert">{categoryLoad.error}{categories.length > 0 ? ' Showing the last loaded list.' : ''}</p>
      <Button variant="outline" onClick={() => reload()}>Retry categories</Button>
    </div>}
    {error && !selected && <ErrorState message={error}/>}{notice && <Alert tone="success">{notice}</Alert>}
    <form className="category-form" onSubmit={add}><Field label="Category name" required><input value={name} onChange={event => setName(event.target.value)} maxLength={255}/></Field><Button type="submit" busy={busy}>{busy ? 'Adding…' : 'Add category'}</Button></form>
    <div className="category-list">{categories.map(category => <div key={category.id}><span>{category.name}</span><Button variant="ghost" disabled={busy} onClick={() => { setError(''); setSelected(category) }}>Delete</Button></div>)}</div>
    {selected && <ModalDialog size="small" label="Delete category" busy={busy} onClose={() => { setError(''); setSelected(null) }}><section className="portal-action-modal"><h2>Delete category</h2><p>Delete “{selected.name}”? This action cannot be undone.</p>{error && <ErrorState message={error}/>}<div className="ui-page-actions"><Button variant="outline" disabled={busy} onClick={() => { setError(''); setSelected(null) }}>Cancel</Button><Button variant="danger" busy={busy} onClick={remove}>{busy ? 'Deleting…' : 'Delete category'}</Button></div></section></ModalDialog>}
  </>;
}
