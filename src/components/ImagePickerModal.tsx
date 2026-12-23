import { useEffect, useState } from 'react';
import {
  Camera,
  Check,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Link2,
  Loader2,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { DeluxeProgram } from '../types/recipe';
import { PRESET_IMAGES } from '../types/recipe';
import {
  compressImageFile,
  searchPexelsPhotos,
  searchWebImages,
  type PexelsPhotoResult,
  type WebImageResult,
} from '../services/imageService';
import { useDismiss } from '../hooks';

export type ImagePickerTab = 'gallery' | 'google' | 'pexels' | 'camera' | 'url';

interface ImagePickerModalProps {
  initialQuery: string;
  initialTab?: ImagePickerTab;
  program?: DeluxeProgram;
  currentImageUrl?: string;
  onSelect: (imageUrl: string) => void;
  onClose: () => void;
}

export function ImagePickerModal({
  initialQuery,
  initialTab = 'gallery',
  currentImageUrl,
  onSelect,
  onClose,
}: ImagePickerModalProps) {
  const [tab, setTab] = useState<ImagePickerTab>(initialTab);

  // Pexels Pro search state
  const [searchTerm, setSearchTerm] = useState(initialQuery || '');
  const [searching, setSearching] = useState(false);
  const [pexelsConfigured, setPexelsConfigured] = useState(true);
  const [pexelsError, setPexelsError] = useState<string | null>(null);
  const [results, setResults] = useState<PexelsPhotoResult[]>([]);
  const [searchedOnce, setSearchedOnce] = useState(false);

  // Google / Web specific image search state
  const [webTerm, setWebTerm] = useState(initialQuery || '');
  const [webMode, setWebMode] = useState<'exact' | 'icecream'>('exact');
  const [webSearching, setWebSearching] = useState(false);
  const [webResults, setWebResults] = useState<WebImageResult[]>([]);
  const [webEngine, setWebEngine] = useState<'google' | 'web'>('web');
  const [hasGoogleEngine, setHasGoogleEngine] = useState(false);
  const [webError, setWebError] = useState<string | null>(null);
  const [webSearchedOnce, setWebSearchedOnce] = useState(false);

  // Camera / Upload state
  const [compressing, setCompressing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Paste URL state
  const [pastedUrl, setPastedUrl] = useState(
    currentImageUrl && currentImageUrl.startsWith('http') ? currentImageUrl : ''
  );
  const [urlError, setUrlError] = useState(false);

  const runPexelsSearch = async (term: string) => {
    if (!term.trim()) return;
    setSearching(true);
    setSearchedOnce(true);
    setPexelsError(null);
    try {
      const res = await searchPexelsPhotos(term);
      setPexelsConfigured(res.configured);
      setResults(res.photos);
      if (res.error) setPexelsError(res.error);
    } finally {
      setSearching(false);
    }
  };

  const runWebSearch = async (term: string, mode: 'exact' | 'icecream' = webMode) => {
    if (!term.trim()) return;
    setWebSearching(true);
    setWebSearchedOnce(true);
    setWebError(null);
    try {
      const res = await searchWebImages(term, mode);
      setWebEngine(res.engine);
      setHasGoogleEngine(res.hasGoogleEngine);
      setWebResults(res.photos);
      if (res.error) setWebError(res.error);
    } finally {
      setWebSearching(false);
    }
  };

  useDismiss(onClose);

  useEffect(() => {
    if (tab === 'pexels' && !searchedOnce && searchTerm.trim()) {
      runPexelsSearch(searchTerm);
    }
    if (tab === 'google' && !webSearchedOnce && webTerm.trim()) {
      runWebSearch(webTerm, webMode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const handleFileSelected = async (file: File) => {
    setCompressing(true);
    setUploadError(null);
    try {
      const compressed = await compressImageFile(file);
      onSelect(compressed);
      onClose();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'No se pudo procesar la foto.');
    } finally {
      setCompressing(false);
    }
  };

  const handleApplyUrl = () => {
    const clean = pastedUrl.trim();
    if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
      setUrlError(true);
      return;
    }
    onSelect(clean);
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Elegir foto de receta"
    >
      <div className="modal-panel" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ImageIcon size={18} color="var(--accent-terracotta)" />
            <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.22rem', margin: 0 }}>
              Elegir Foto de Receta
            </h2>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`chip ${tab === 'gallery' ? 'active' : ''}`}
              onClick={() => setTab('gallery')}
            >
              <Sparkles size={13} /> Galería Creami ({PRESET_IMAGES.length})
            </button>
            <button
              type="button"
              className={`chip ${tab === 'google' ? 'active' : ''}`}
              onClick={() => setTab('google')}
            >
              <Globe size={13} /> Google / Web
            </button>
            <button
              type="button"
              className={`chip ${tab === 'pexels' ? 'active' : ''}`}
              onClick={() => setTab('pexels')}
            >
              <Search size={13} /> Fotos Pro
            </button>
            <button
              type="button"
              className={`chip ${tab === 'camera' ? 'active' : ''}`}
              onClick={() => setTab('camera')}
            >
              <Camera size={13} /> Cámara / Subir
            </button>
            <button
              type="button"
              className={`chip ${tab === 'url' ? 'active' : ''}`}
              onClick={() => setTab('url')}
            >
              <Link2 size={13} /> Pegar URL
            </button>
          </div>

          {/* TAB 1: CURATED ARTISANAL GALLERY (13 PHOTOS) */}
          {tab === 'gallery' && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(135px, 1fr))',
                gap: 10,
              }}
            >
              {PRESET_IMAGES.map((img) => (
                <button
                  key={img.url}
                  type="button"
                  onClick={() => {
                    onSelect(img.url);
                    onClose();
                  }}
                  style={{
                    padding: 0,
                    border:
                      currentImageUrl === img.url
                        ? '2px solid var(--accent-terracotta)'
                        : '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    overflow: 'hidden',
                    background: 'var(--bg-card)',
                    textAlign: 'left',
                  }}
                >
                  <img
                    src={img.url}
                    alt={img.label}
                    loading="lazy"
                    style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover' }}
                  />
                  <div style={{ padding: '6px 8px', fontSize: '0.75rem', fontWeight: 600 }}>
                    {img.label}
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* TAB 2: GOOGLE / WEB SPECIFIC SEARCH (SNICKERS, OREO, BRANDS, ICE CREAM) */}
          {tab === 'google' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="field">
                <label className="field-label" htmlFor="img-google-term">
                  Buscar fotos específicas (ej. Snickers, Oreo, Ferrero, helado de Nutella...)
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    id="img-google-term"
                    className="input"
                    style={{ flex: 1, minWidth: 180 }}
                    placeholder="Ej. Snickers, Oreo, Kinder Bueno, Ferrero Rocher..."
                    value={webTerm}
                    onChange={(e) => setWebTerm(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        runWebSearch(webTerm, webMode);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => runWebSearch(webTerm, webMode)}
                    disabled={webSearching}
                  >
                    {webSearching ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
                    Buscar
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`chip ${webMode === 'exact' ? 'active' : ''}`}
                    onClick={() => {
                      setWebMode('exact');
                      if (webTerm.trim()) runWebSearch(webTerm, 'exact');
                    }}
                  >
                    Búsqueda exacta
                  </button>
                  <button
                    type="button"
                    className={`chip ${webMode === 'icecream' ? 'active' : ''}`}
                    onClick={() => {
                      setWebMode('icecream');
                      if (webTerm.trim()) runWebSearch(webTerm, 'icecream');
                    }}
                  >
                    + Helado
                  </button>
                </div>

                {webTerm.trim() && (
                  <a
                    href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(
                      webMode === 'icecream' ? `${webTerm.trim()} helado` : webTerm.trim()
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      color: 'var(--accent-terracotta)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    Abrir en Google Imágenes <ExternalLink size={12} />
                  </a>
                )}
              </div>

              {webSearching ? (
                <div style={{ padding: '24px 0', textAlign: 'center', fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
                  <Loader2 size={20} className="spin" style={{ display: 'inline', marginRight: 8, verticalAlign: '-4px' }} />
                  Buscando imágenes de "{webTerm}"...
                </div>
              ) : webResults.length > 0 ? (
                <>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
                      gap: 10,
                    }}
                  >
                    {webResults.map((photo) => (
                      <button
                        key={photo.id}
                        type="button"
                        onClick={() => {
                          onSelect(photo.url);
                          onClose();
                        }}
                        style={{
                          padding: 0,
                          border:
                            currentImageUrl === photo.url
                              ? '2px solid var(--accent-terracotta)'
                              : '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-sm)',
                          overflow: 'hidden',
                          background: 'var(--bg-card)',
                          textAlign: 'left',
                        }}
                      >
                        <img
                          src={photo.thumbnail}
                          alt={photo.title}
                          loading="lazy"
                          style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', background: 'var(--bg-linen)' }}
                        />
                        <div
                          style={{
                            padding: '5px 8px',
                            fontSize: '0.72rem',
                            color: 'var(--ink-muted)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {photo.source}
                        </div>
                      </button>
                    ))}
                  </div>

                  {!hasGoogleEngine && webEngine === 'web' && (
                    <details style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                        ¿Quieres resultados 100% directos de Google Imágenes aquí? (Opcional, gratis)
                      </summary>
                      <p style={{ margin: '6px 0 0' }}>
                        Obtén 2,500 búsquedas gratis sin tarjeta en{' '}
                        <a
                          href="https://serper.dev"
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: 'var(--accent-terracotta)', fontWeight: 700 }}
                        >
                          serper.dev
                        </a>{' '}
                        y agrega <code>SERPER_API_KEY</code> en <strong>Vercel → Environment Variables</strong> (o usa{' '}
                        <code>GOOGLE_SEARCH_API_KEY</code> + <code>GOOGLE_SEARCH_CX</code>).
                      </p>
                    </details>
                  )}
                </>
              ) : webSearchedOnce ? (
                <p style={{ fontSize: '0.86rem', color: 'var(--ink-muted)', margin: 0 }}>
                  {webError ||
                    'No encontramos imágenes con ese término. Prueba con el nombre corto (ej. "Snickers" o "Oreo") o abre Google Imágenes arriba.'}
                </p>
              ) : null}
            </div>
          )}

          {/* TAB 2: UNSPLASH / PIXABAY PRO PHOTOGRAPHY */}
          {tab === 'pexels' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="field">
                <label className="field-label" htmlFor="img-pexels-term">
                  Fotografía profesional gratuita (Unsplash)
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    id="img-pexels-term"
                    className="input"
                    style={{ flex: 1, minWidth: 180 }}
                    placeholder="Ej. vanilla, strawberry, chocolate, matcha, mango..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        runPexelsSearch(searchTerm);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => runPexelsSearch(searchTerm)}
                    disabled={searching}
                  >
                    {searching ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
                    Buscar
                  </button>
                </div>
              </div>

              {!pexelsConfigured && (
                <div className="callout" style={{ marginBottom: 0 }}>
                  <div>
                    <strong>Activa Fotos Pro con Unsplash gratis (1 minuto):</strong> crea una app gratuita en{' '}
                    <a
                      href="https://unsplash.com/developers"
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: 'var(--accent-terracotta)', fontWeight: 700 }}
                    >
                      unsplash.com/developers <ExternalLink size={12} style={{ display: 'inline' }} />
                    </a>{' '}
                    y agrega tu <strong>Access Key</strong> en <strong>Vercel → Environment Variables</strong> como <code>UNSPLASH_ACCESS_KEY</code>.
                  </div>
                </div>
              )}

              {searching ? (
                <div style={{ padding: '24px 0', textAlign: 'center', fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
                  <Loader2 size={20} className="spin" style={{ display: 'inline', marginRight: 8, verticalAlign: '-4px' }} />
                  Buscando fotos profesionales...
                </div>
              ) : results.length > 0 ? (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))',
                    gap: 10,
                  }}
                >
                  {results.map((photo) => (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => {
                        onSelect(photo.url);
                        onClose();
                      }}
                      style={{
                        padding: 0,
                        border:
                          currentImageUrl === photo.url
                            ? '2px solid var(--accent-terracotta)'
                            : '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-sm)',
                        overflow: 'hidden',
                        background: 'var(--bg-card)',
                        textAlign: 'left',
                      }}
                    >
                      <img
                        src={photo.thumbnail}
                        alt={photo.title}
                        loading="lazy"
                        style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover' }}
                      />
                      <div style={{ padding: '5px 8px', fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                        Foto por <strong style={{ color: 'var(--ink-primary)' }}>{photo.photographer}</strong>
                      </div>
                    </button>
                  ))}
                </div>
              ) : searchedOnce && pexelsConfigured ? (
                <p style={{ fontSize: '0.86rem', color: 'var(--ink-muted)', margin: 0 }}>
                  {pexelsError || 'No encontramos resultados con ese término. Prueba palabras en inglés como chocolate, mango o vanilla.'}
                </p>
              ) : null}
            </div>
          )}

          {/* TAB 3: CAMERA & GALLERY UPLOAD (AUTO-COMPRESSED FOR CLOUD SYNC) */}
          {tab === 'camera' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                Tómale foto a tu propio helado de la Ninja Creami Deluxe o elige una imagen de tu celular. Se optimiza automáticamente para sincronizarse en tu cuenta de Firebase.
              </p>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <label className="btn btn-accent" style={{ cursor: 'pointer' }}>
                  {compressing ? <Loader2 size={15} className="spin" /> : <Camera size={15} />}
                  Tomar foto con cámara
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFileSelected(f);
                    }}
                  />
                </label>

                <label className="btn btn-secondary" style={{ cursor: 'pointer' }}>
                  <Upload size={15} /> Elegir de tu galería
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFileSelected(f);
                    }}
                  />
                </label>
              </div>
              {uploadError && (
                <div className="callout warn" style={{ marginTop: 12, textAlign: 'left' }}>
                  {uploadError}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: PASTE IMAGE URL (GOOGLE IMAGES / PINTEREST) */}
          {tab === 'url' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="field">
                <label className="field-label" htmlFor="img-paste-url">
                  Pega el enlace directo de cualquier foto (Google Imágenes, Pinterest, etc.)
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    id="img-paste-url"
                    type="url"
                    className="input"
                    style={{ flex: 1, minWidth: 180 }}
                    placeholder="https://..."
                    value={pastedUrl}
                    onChange={(e) => {
                      setPastedUrl(e.target.value);
                      setUrlError(false);
                    }}
                  />
                  <button type="button" className="btn btn-primary btn-sm" onClick={handleApplyUrl}>
                    <Check size={14} /> Usar foto
                  </button>
                </div>
                {urlError && (
                  <span style={{ fontSize: '0.8rem', color: 'var(--accent-berry)', fontWeight: 600 }}>
                    Ingresa un enlace válido que empiece con https://
                  </span>
                )}
              </div>

              {pastedUrl.startsWith('http') && (
                <div
                  style={{
                    height: 180,
                    borderRadius: 'var(--radius-md)',
                    overflow: 'hidden',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-linen)',
                  }}
                >
                  <img
                    src={pastedUrl}
                    alt="Vista previa"
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    onError={() => setUrlError(true)}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
