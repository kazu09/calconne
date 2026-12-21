import path from 'node:path';
import fs from 'node:fs';

// tsx と dist/server/src で同じ保存先を使う。
const root = fs.existsSync(path.join(__dirname, '../package.json'))
  ? path.resolve(__dirname, '..')
  : path.resolve(__dirname, '../../..');
export const dataRoot = path.resolve(process.env.CALCONNE_HOME || root);
export const auditSetupFile = path.join(dataRoot, 'data', 'initial-auditor.json');
export const initialPasswordFile = path.join(dataRoot, 'data', 'initial-admin.txt');
export const configFile = process.env.CALCONNE_CONFIG || path.join(root, 'config.json');
