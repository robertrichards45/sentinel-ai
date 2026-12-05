import { Buffer } from 'buffer';
(globalThis as any).Buffer = (globalThis as any).Buffer ?? Buffer;

// First: catch startup errors so Alice shows them instead of closing (see src/startupGuard.tsx).
import { recordCrash, withGuard, StartupError } from './src/startupGuard';
import { registerRootComponent } from 'expo';

let Root: any;
try { Root = withGuard(require('./App').default); }
catch (e) { recordCrash(e, 'import'); Root = StartupError; }

registerRootComponent(Root);
