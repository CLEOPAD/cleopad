import { useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export type LegalTab = 'terminos' | 'privacidad' | 'riesgos';
const TABS: { key: LegalTab; label: string }[] = [
  { key: 'terminos', label: 'Términos' },
  { key: 'privacidad', label: 'Privacidad' },
  { key: 'riesgos', label: 'Riesgos' },
];
const UPDATED = '3 de diciembre de 2026';

const H = ({ children }: { children: string }) => <h3 className="mt-4 text-xs font-bold text-zinc-100">{children}</h3>;
const P = ({ children }: { children: React.ReactNode }) => <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">{children}</p>;

function Terminos() {
  return (
    <>
      <P>CLEOPAD es una aplicación para explorar monedas de Solana, operar con ellas y lanzar monedas propias. Al usarla aceptas estos términos. Si no estás de acuerdo, no la uses.</P>
      <H>1. Qué es CLEOPAD (y qué no)</H>
      <P>Es una herramienta tecnológica. No somos un banco, un corredor, un asesor ni un intercambio regulado. No custodiamos tus fondos: tú firmas cada operación con tu wallet y las transacciones ocurren en la blockchain de Solana, donde no se pueden deshacer.</P>
      <H>2. Sin consejo financiero</H>
      <P>Nada en la app (precios, rankings, calls, rendimiento de callers, monedas verificadas, destacadas o en tendencia) es consejo de inversión. Las calls las escriben otros usuarios; CLEOPAD no las revisa ni garantiza nada de ellas.</P>
      <H>3. Lanzar monedas</H>
      <P>Cualquier persona puede lanzar una moneda. Eres el único responsable de lo que publicas (nombre, símbolo, imagen, descripción, enlaces). Prohibido: suplantar a otras personas o marcas, contenido ilegal, sexual, violento o engañoso, y cualquier intento de estafa. CLEOPAD puede ocultar imágenes, quitar insignias, retirar una moneda de los listados o bloquear cuentas, pero no puede borrar ni detener una moneda ya creada en la blockchain.</P>
      <P>Una moneda lanzada con CLEOPAD no es una promesa de valor. El creador no recibe ninguna garantía de volumen, precio o liquidez futura.</P>
      <H>4. Comisiones</H>
      <P>Mostramos las comisiones antes de que firmes. CLEOPAD no cobra tarifa de lanzamiento: solo pagas la tarifa on-chain de creación de la curva, el rent de las cuentas y las comisiones de la red de Solana. En compras y ventas, la app cobra un 0,5 % y la curva tiene su propia comisión de trading (una parte va al creador y otra a CLEOPAD). Las operaciones firmadas no se reembolsan.</P>
      <H>5. Uso permitido</H>
      <P>No uses la app para blanquear dinero, evadir sanciones, manipular mercados, atacar el servicio o automatizar abusos. Es tu responsabilidad cumplir las leyes de tu país, incluidas las fiscales. La app puede no estar disponible en algunas jurisdicciones; si usarla está prohibido donde vives, no la uses.</P>
      <H>6. Sin garantías ni responsabilidad</H>
      <P>El servicio se ofrece «tal cual», sin garantía de disponibilidad ni de que esté libre de errores. Los datos de precio vienen de terceros (Jupiter, DexScreener, GeckoTerminal, Meteora, RPC de Solana) y pueden fallar o retrasarse. En la medida que permita la ley, CLEOPAD no responde por pérdidas derivadas del uso de la app, de los contratos de terceros, de fallos de la red o de decisiones tuyas.</P>
      <H>7. Cambios</H>
      <P>Podemos actualizar estos términos; el uso continuado implica aceptarlos. Última actualización: {UPDATED}.</P>
    </>
  );
}

function Privacidad() {
  return (
    <>
      <P>Recogemos lo mínimo para que la app funcione. No vendemos datos.</P>
      <H>Qué guardamos</H>
      <P>Tu identificador de usuario de Privy, tu wallet pública, el perfil que decidas completar (nombre, bio, avatar), tus calls, guardados, seguidos, alertas, historial de operaciones hechas desde la app, y los lanzamientos que creas (nombre, símbolo, imagen, descripción, enlaces). Todo lo que publicas (calls, perfil, monedas) es público.</P>
      <H>Qué NO guardamos</H>
      <P>Nunca tenemos tus claves privadas ni tu frase secreta. Las firmas se hacen en tu dispositivo con tu wallet.</P>
      <H>Servicios de terceros</H>
      <P>Privy (inicio de sesión y wallet integrada), Supabase (base de datos e imágenes), Cloudflare (alojamiento y red), y proveedores de datos y RPC de Solana. Cada uno procesa los datos necesarios para su función bajo sus propias políticas. Las transacciones en Solana son públicas y permanentes.</P>
      <H>Imágenes</H>
      <P>Las imágenes que subes se reducen en tu dispositivo y se guardan en un almacenamiento público. Cualquiera con el enlace puede verlas. No subas fotos con datos personales.</P>
      <H>Notificaciones y almacenamiento local</H>
      <P>Si las activas, guardamos la suscripción push de tu navegador. La app usa almacenamiento local y caché del navegador para funcionar sin conexión y recordar preferencias.</P>
      <H>Tus derechos</H>
      <P>Puedes editar tu perfil y tus monedas en la app. Para pedir que borremos tus datos personales (salvo lo que ya está en la blockchain, que no podemos borrar), escríbenos por el canal de soporte indicado en la cuenta oficial de CLEOPAD. Última actualización: {UPDATED}.</P>
    </>
  );
}

function Riesgos() {
  return (
    <>
      <P><strong className="text-amber-200">Operar y lanzar monedas es de alto riesgo. Puedes perder todo lo que pongas.</strong></P>
      <H>Riesgos principales</H>
      <ul className="mt-1.5 list-disc space-y-1.5 pl-4 text-[11px] leading-relaxed text-zinc-400">
        <li>La mayoría de las monedas nuevas pierden casi todo su valor. Muchas son estafas («rug pulls»), aunque la liquidez de las curvas de CLEOPAD esté bloqueada: el precio puede caer igual.</li>
        <li>Puede haber poca liquidez: quizá no puedas vender a un precio razonable, o no puedas vender.</li>
        <li>El precio puede moverse entre que ves la cotización y se confirma tu transacción (deslizamiento).</li>
        <li>Las transacciones son irreversibles. Un envío a una dirección equivocada no se recupera.</li>
        <li>La insignia «verificado» indica que alguien del equipo revisó la identidad del proyecto o usuario; no garantiza que la moneda sea segura ni que vaya a subir.</li>
        <li>Los contratos de terceros (Meteora, Jupiter) o la red de Solana pueden fallar.</li>
        <li>Las calls y el rendimiento de los callers son opiniones pasadas; no predicen resultados.</li>
        <li>Los impuestos sobre tus ganancias dependen de tu país y son tu responsabilidad.</li>
      </ul>
      <P>Invierte solo dinero que puedas permitirte perder por completo. Investiga por tu cuenta antes de operar. Si eres menor de edad según la ley de tu país, no uses la app.</P>
    </>
  );
}

export function LegalDialog({ tab, onClose, onTab }: { tab: LegalTab; onClose: () => void; onTab: (t: LegalTab) => void }) {
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label="Información legal" data-testid="legal-dialog" onClick={onClose}>
      <div className="flex max-h-[88dvh] w-full max-w-[480px] flex-col rounded-t-3xl border border-zinc-800 bg-zinc-950 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-4 py-3">
          <div className="flex gap-1">
            {TABS.map((t) => (
              <button key={t.key} type="button" onClick={() => onTab(t.key)} data-testid={`legal-tab-${t.key}`} className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${tab === t.key ? 'bg-lime-300 text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'}`}>{t.label}</button>
            ))}
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-full p-1.5 text-zinc-400 hover:text-zinc-100" data-testid="legal-close"><X size={16} /></button>
        </div>
        <div className="overflow-y-auto px-4 pb-6 pt-1">
          {tab === 'terminos' && <Terminos />}
          {tab === 'privacidad' && <Privacidad />}
          {tab === 'riesgos' && <Riesgos />}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Enlaces pequeños que abren el diálogo; se usa en el pie de la app y dentro del formulario de lanzamiento. */
export function LegalLinks({ className = '' }: { className?: string }) {
  const [tab, setTab] = useState<LegalTab | null>(null);
  return (
    <>
      <p className={`text-[10px] leading-relaxed text-zinc-600 ${className}`} data-testid="legal-links">
        {TABS.map((t, i) => (
          <span key={t.key}>{i > 0 && ' · '}<button type="button" onClick={() => setTab(t.key)} className="underline decoration-zinc-700 underline-offset-2 hover:text-zinc-300" data-testid={`legal-open-${t.key}`}>{t.label}</button></span>
        ))}
      </p>
      {tab && <LegalDialog tab={tab} onTab={setTab} onClose={() => setTab(null)} />}
    </>
  );
}

/** Contenido completo (Términos, Aviso de riesgo y Privacidad) para la página /legal. */
export function LegalBody() {
  return <>
    <h2 className="mt-5 text-base font-black text-zinc-100">Aviso de riesgo</h2><Riesgos />
    <h2 className="mt-7 text-base font-black text-zinc-100">Términos de uso</h2><Terminos />
    <h2 className="mt-7 text-base font-black text-zinc-100">Privacidad</h2><Privacidad />
  </>;
}

export function LegalFooter() {
  return (
    <footer className="mt-8 border-t border-zinc-900 pt-4 text-center">
      <p className="text-[10px] leading-relaxed text-zinc-600">CLEOPAD no es consejo financiero. Operar monedas es de alto riesgo y puedes perderlo todo.</p>
      <LegalLinks className="mt-1" />
      <p className="mt-1 text-[10px] leading-relaxed text-zinc-600" data-testid="info-links">
        <a href="/como-funciona" className="underline decoration-zinc-700 underline-offset-2 hover:text-zinc-300">Cómo funciona</a> · <a href="/transparencia" className="underline decoration-zinc-700 underline-offset-2 hover:text-zinc-300">Transparencia</a> · <a href="/proximamente" className="underline decoration-zinc-700 underline-offset-2 hover:text-zinc-300">Próximamente</a> · <a href="/legal" className="underline decoration-zinc-700 underline-offset-2 hover:text-zinc-300">Legal</a>
      </p>
    </footer>
  );
}
