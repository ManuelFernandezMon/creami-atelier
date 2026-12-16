import { useEffect, useState } from 'react';
import { Check, Image as ImageIcon, Loader2, RefreshCw, Search, Sparkles, Upload, X } from 'lucide-react';
import type { DeluxeProgram } from '../types/recipe';
import { PRESET_IMAGES } from '../types/recipe';
import {
  buildAIImageUrl,
  searchRoyaltyFreePhotos,
  type StockPhotoResult,
} from '../services/imageService';

export type ImagePickerTab = 'search' | 'ai' | 'upload';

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
  initialTab = 'search',
  program,
  currentImageUrl,
  onSelect,
  onClose,
}: ImagePickerModalProps) {
  const [tab, setTab] = useState<ImagePickerTab>(initialTab);

  // Stock photo search state (instant, no 45s limit)
  const [searchTerm, setSearchTerm] = useState(initialQuery || '');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<StockPhotoResult[]>([]);
  const [searchedOnce, setSearchedOnce] = useState(false);

  // AI generation state (Pollinations.ai)
  const [aiPrompt, setAiPrompt] = useState(initialQuery || 'Helado artesanal cremoso');
  const [aiPreviewUrl, setAiPreviewUrl] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const runSearch = async (term: string) => {
    if (!term.trim()) return;
    setSearching(true);
    setSearchedOnce(true);
    try {
      const photos = await searchRoyaltyFreePhotos(term);
      setResults(photos);
    } finally {
      setSearching(false);
    }
  };

  // Auto-search immediately when opening on the Search tab so user sees results right away
  useEffect(() => {
    if (tab === 'search' && !searchedOnce && searchTerm.trim()) {
      runSearch(searchTerm);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const handleGenerateAI = () => {
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    const url = buildAIImageUrl(aiPrompt, program, Math.floor(Math.random() * 999999));
    setAiPreviewUrl(url);
  };

  const handleFileUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onSelect(reader.result);
        onClose();
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Elegir foto de receta">
      <div className="modal-panel" style={{ maxWidth: 660 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ImageIcon size={18} color="var(--accent-terracotta)" />
            <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.25rem', margin: 0 }}>
              Foto de la Receta (Gratis)
            </h2>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`chip ${tab === 'search' ? 'active' : ''}`}
              onClick={() => setTab('search')}
            >
              <Search size={13} /> Buscar sin licencia (Rápido)
            </button>
            <button
              type="button"
              className={`chip ${tab === 'ai' ? 'active' : ''}`}
              onClick={() => setTab('ai')}
            >
              <Sparkles size={13} /> Generar con IA
            </button>
            <button
              type="button"
              className={`chip ${tab === 'upload' ? 'active' : ''}`}
              onClick={() => setTab('upload')}
            >
              <Upload size={13} /> Galería / Subir
            </button>
          </div>

          {/* TAB 1: INSTANT ROYALTY-FREE PHOTO SEARCH (OPENVERSE + WIKIMEDIA) */}
          {tab === 'search' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="field">
                <label className="field-label" htmlFor="img-search-term">
                  Fotos reales sin licencia (instantáneo, sin límites de espera)
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    id="img-search-term"
                    className="input"
                    style={{ flex: 1, minWidth: 180 }}
                    placeholder="Ej. chocolate, pistachio, strawberry, matcha, mango..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        runSearch(searchTerm);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => runSearch(searchTerm)}
                    disabled={searching}
                  >
                    {searching ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
                    Buscar
                  </button>
                </div>
              </div>

              {searching ? (
                <div style={{ padding: '24px 0', textAlign: 'center', fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
                  <Loader2 size={20} className="spin" style={{ display: 'inline', marginRight: 8, verticalAlign: '-4px' }} />
                  Buscando fotos reales sin licencia...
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
                        onSelect(photo.thumbnail || photo.url);
                        onClose();
                      }}
                      style={{
                        padding: 0,
                        border:
                          currentImageUrl === photo.url || currentImageUrl === photo.thumbnail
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
                      <div style={{ padding: '6px 8px', fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                        <strong style={{ color: 'var(--ink-primary)' }}>{photo.license}</strong> · {photo.source}
                      </div>
                    </button>
                  ))}
                </div>
              ) : searchedOnce ? (
                <p style={{ fontSize: '0.86rem', color: 'var(--ink-muted)', margin: 0 }}>
                  No encontramos fotos con ese término. Prueba palabras más simples o en inglés (ej. <em>vanilla</em>, <em>mango</em>, <em>chocolate</em>) o usa <strong>Generar con IA</strong>.
                </p>
              ) : null}
            </div>
          )}

          {/* TAB 2: FREE AI GENERATION */}
          {tab === 'ai' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="field">
                <label className="field-label" htmlFor="img-ai-prompt">
                  Generar con IA gratis (Pollinations · ~1 imagen cada 45 seg)
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    id="img-ai-prompt"
                    className="input"
                    style={{ flex: 1, minWidth: 180 }}
                    placeholder="Ej. Helado de Rice Krispy Treats con malvaviscos"
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleGenerateAI();
                      }
                    }}
                  />
                  <button type="button" className="btn btn-accent btn-sm" onClick={handleGenerateAI}>
                    {aiLoading ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
                    {aiPreviewUrl ? 'Regenerar' : 'Generar foto'}
                  </button>
                </div>
              </div>

              {aiPreviewUrl && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div
                    style={{
                      position: 'relative',
                      aspectRatio: '4 / 3',
                      borderRadius: 'var(--radius-md)',
                      overflow: 'hidden',
                      background: 'var(--bg-linen)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    {aiLoading && (
                      <div
                        style={{
                          position: 'absolute',
                          inset: 0,
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 8,
                          background: 'rgba(250, 247, 242, 0.85)',
                          fontSize: '0.86rem',
                          color: 'var(--ink-secondary)',
                          zIndex: 2,
                        }}
                      >
                        <Loader2 size={22} className="spin" />
                        <span>Generando fotografía artesanal con IA...</span>
                      </div>
                    )}
                    <img
                      src={aiPreviewUrl}
                      alt={aiPrompt}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      onLoad={() => setAiLoading(false)}
                      onError={() => setAiLoading(false)}
                    />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={handleGenerateAI}>
                      <RefreshCw size={14} /> Otra variación
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={aiLoading}
                      onClick={() => {
                        onSelect(aiPreviewUrl);
                        onClose();
                      }}
                    >
                      <Check size={14} /> Usar esta foto
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: PRESETS & UPLOAD */}
          {tab === 'upload' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <label className="btn btn-secondary" style={{ alignSelf: 'flex-start', cursor: 'pointer' }}>
                <Upload size={15} /> Subir foto desde tu celular o PC
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileUpload(f);
                  }}
                />
              </label>

              <div>
                <div className="field-label" style={{ marginBottom: 8 }}>
                  Galería incluida
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))',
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
                      }}
                    >
                      <img
                        src={img.url}
                        alt={img.label}
                        style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover' }}
                      />
                      <div style={{ padding: '5px 7px', fontSize: '0.72rem', fontWeight: 600 }}>
                        {img.label}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
