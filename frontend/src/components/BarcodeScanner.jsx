import { useEffect, useRef, useState } from 'react';
import Modal from './Modal.jsx';

// Lector de código de barras con la cámara (celular o webcam).
// Requiere HTTPS (o localhost) para que el navegador permita usar la cámara.
export default function BarcodeScanner({ onDetected, onClose }) {
  const videoRef = useRef(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let controls;
    let cancelado = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador no permite usar la cámara (se requiere HTTPS).');
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        const reader = new BrowserMultiFormatReader();
        controls = await reader.decodeFromConstraints(
          { video: { facingMode: 'environment' } },
          videoRef.current,
          (result) => {
            if (result && !cancelado) {
              cancelado = true;
              navigator.vibrate?.(80);
              controls?.stop();
              onDetected(result.getText());
            }
          }
        );
        if (cancelado) controls.stop();
      } catch (e) {
        setError(e.name === 'NotAllowedError' ? 'Permiso de cámara denegado.' : e.message);
      }
    })();
    return () => { cancelado = true; controls?.stop(); };
  }, [onDetected]);

  return (
    <Modal title="Escanear código de barras" onClose={onClose}>
      {error ? <div className="alert error">{error}</div> : (
        <div className="scanner">
          <video ref={videoRef} muted playsInline />
          <div className="scanner-line" />
        </div>
      )}
      <p className="muted small center">Apunta la cámara al código de barras del producto.</p>
    </Modal>
  );
}
