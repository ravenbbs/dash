import { cn } from "@/lib/utils";

const TestModeNote = ({ className }: { className?: string }) => (
  <p className={cn("rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900", className)}>
    <strong>Modo de prueba.</strong> No se cobra nada. Para probar Premium usa la tarjeta{" "}
    <code className="whitespace-nowrap font-semibold">4242 4242 4242 4242</code>, con cualquier fecha futura y
    cualquier CVC. No escribas una tarjeta real.
  </p>
);

export default TestModeNote;
