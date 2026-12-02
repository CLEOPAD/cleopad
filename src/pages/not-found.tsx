export default function NotFound() {
  return (
    <div className="grid min-h-[100dvh] place-items-center bg-[#0d0d0f] p-6 text-center">
      <div>
        <h1 className="text-2xl font-black text-zinc-100">404</h1>
        <p className="mt-2 text-sm text-zinc-500">Esta página no existe.</p>
        <a href="/" className="mt-5 inline-block rounded-xl bg-lime-300 px-5 py-3 text-sm font-bold text-zinc-950">Ir al inicio</a>
      </div>
    </div>
  );
}
