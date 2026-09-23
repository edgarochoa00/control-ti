import '@radix-ui/themes/styles.css';
import '@fontsource-variable/inter';
import './globals.css';
import { Theme } from '@radix-ui/themes';
export const metadata = { title: 'Control TI · Inventario y soporte', description: 'El espacio de trabajo para cuidar los equipos de tu espacio de trabajo.' };
export default function RootLayout({ children }) { return <html lang="es"><body><Theme accentColor="amber" grayColor="slate" radius="large" scaling="100%" appearance="dark">{children}</Theme></body></html>; }
