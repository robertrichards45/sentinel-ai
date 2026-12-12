import { Buffer } from 'buffer';
(globalThis as any).Buffer = (globalThis as any).Buffer ?? Buffer;

import React from 'react';
import { registerRootComponent } from 'expo';
import { CrashGuard } from './src/crashGuard';

// App is loaded inside the guard, so an error while its modules start shows the recovery screen instead of closing Alice.
const Root = () => React.createElement(CrashGuard, { load: () => require('./App').default });
registerRootComponent(Root);
