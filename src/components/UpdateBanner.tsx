import { Download, RefreshCw, Sparkles, X } from 'lucide-react';
import type { ReleaseUpdateInfo } from '../services/updateService';
import { applyPWAUpdate, isNativeAndroid } from '../services/updateService';

interface UpdateBannerProps {
  pwaUpdateReady: boolean;
  releaseUpdate: ReleaseUpdateInfo | null;
  onDismiss: () => void;
}

export function UpdateBanner({ pwaUpdateReady, releaseUpdate, onDismiss }: UpdateBannerProps) {
  const nativeAndroid = isNativeAndroid();
  const hasRelease = Boolean(releaseUpdate?.hasUpdate);

  if (!pwaUpdateReady && !hasRelease) return null;

  const downloadTarget = releaseUpdate?.apkUrl || releaseUpdate?.releaseUrl;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        background: 'var(--bg-espresso)',
        color: 'var(--ink-on-dark)',
        borderBottom: '1px solid rgba(255,255,255,0.1)',
      }}
    >
      <div
        style={{
          maxWidth: 1180,
          margin: '0 auto',
          padding: '10px 20px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          fontSize: '0.86rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <Sparkles size={16} color="#E68A62" style={{ flexShrink: 0 }} />
          <span>
            {hasRelease ? (
              <>
                <strong>Nueva versión v{releaseUpdate?.latestVersion} disponible.</strong>{' '}
                {nativeAndroid
                  ? 'Descarga el nuevo APK para actualizar tu app.'
                  : 'Actualiza ahora para ver las mejoras más recientes.'}
              </>
            ) : (
              <>
                <strong>Nueva actualización de Creami Atelier lista.</strong> Recarga para aplicar los últimos cambios.
              </>
            )}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {nativeAndroid && downloadTarget ? (
            <a
              href={downloadTarget}
              target="_blank"
              rel="noreferrer"
              className="btn btn-accent btn-sm"
              style={{ textDecoration: 'none' }}
            >
              <Download size={14} /> Descargar APK v{releaseUpdate?.latestVersion}
            </a>
          ) : (
            <button type="button" className="btn btn-accent btn-sm" onClick={() => applyPWAUpdate()}>
              <RefreshCw size={14} /> Actualizar ahora
            </button>
          )}

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Ocultar aviso de actualización"
            style={{
              background: 'transparent',
              border: 'none',
              color: 'rgba(250, 247, 242, 0.72)',
              padding: 4,
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            <X size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
