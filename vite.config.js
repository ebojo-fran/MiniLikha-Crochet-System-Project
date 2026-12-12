import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import fs from 'node:fs';

function copyStaticSupportFiles() {
  return {
    name: 'copy-static-support-files',
    closeBundle() {
      const rootDir = __dirname;
      const outDir = resolve(rootDir, 'dist');
      const copies = [
        ['Navigation/Navigation.html', 'Navigation/Navigation.html'],
        ['Navigation/Navigation.css', 'Navigation/Navigation.css'],
        ['Navigation/Navigation.js', 'Navigation/Navigation.js'],
        ['lib/figmaTheme.css', 'lib/figmaTheme.css'],
      ];
      for (const [srcRel, dstRel] of copies) {
        const src = resolve(rootDir, srcRel);
        const dst = resolve(outDir, dstRel);
        if (fs.existsSync(src)) {
          fs.mkdirSync(resolve(dst, '..'), { recursive: true });
          fs.copyFileSync(src, dst);
        }
      }
      const assetsSrc = resolve(rootDir, 'assets');
      const assetsDst = resolve(outDir, 'assets');
      if (fs.existsSync(assetsSrc)) {
        fs.cpSync(assetsSrc, assetsDst, { recursive: true });
      }
    },
  };
}

export default defineConfig({
  plugins: [copyStaticSupportFiles()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        dashboard: resolve(__dirname, 'Dashboard/Dashboard.html'),
        products: resolve(__dirname, 'Product Management/ProductManagement.html'),
        inventory: resolve(__dirname, 'Inventory/Inventory.html'),
        customers: resolve(__dirname, 'Customer Management/CustomerManagement.html'),
        transactions: resolve(__dirname, 'Transactions/Transactions.html'),
        reports: resolve(__dirname, 'Reports/Reports.html'),
        staff: resolve(__dirname, 'Staff Management/StaffManagement.html'),
        settings: resolve(__dirname, 'Settings/Settings.html'),
      },
    },
  },
});
