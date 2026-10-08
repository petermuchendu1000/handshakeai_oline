// Tooling packages lint with the shared config by relative path: depending on
// @pantheons/eslint-config here would make the tooling package graph cyclic (Turborepo rejects cycles).
import { pantheons } from '../eslint-config/src/index.js';

export default pantheons({ packageKind: 'tooling' });
