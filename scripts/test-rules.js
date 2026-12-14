/**
 * CAPFIT - Verificador de Reglas de Seguridad de Firestore (`firestore.rules`)
 * Valida que:
 * 1. No exista NINGUNA regla permisiva `request.auth == null` en todo el archivo.
 * 2. `store_secrets/{storeId}` y `webhook_events/{eventId}` estén 100% bloqueados a clientes (server-only Admin SDK).
 * 3. `stores/{storeId}` rechace documentos con `adminUsername` o `adminPassword`.
 * 4. Los campos financieros, de suscripción, pagos y cuotas sean inmutables para no-SuperAdmins.
 * 5. `orders/{orderId}` y `store_owners/{ownerId}` bloqueen escrituras directas no privilegiadas.
 * Uso: npm run test:rules
 */

const fs = require('fs');
const path = require('path');

function stripComments(rulesText) {
  return rulesText
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
}

function verifyRulesFile() {
  const rulesPath = path.join(__dirname, '..', 'firestore.rules');
  const content = fs.readFileSync(rulesPath, 'utf8');
  const codeOnly = stripComments(content);

  const checks = [
    {
      name: 'Cero reglas permisivas con request.auth == null',
      passed: !codeOnly.includes('request.auth == null')
    },
    {
      name: 'Bloqueo total de colección privada store_secrets/{storeId} (Admin SDK only)',
      passed: /match\s+\/store_secrets\/\{storeId\}\s*\{[\s\S]*?allow read, write:\s*if false;/.test(codeOnly)
    },
    {
      name: 'Bloqueo total de colección webhook_events/{eventId} (Admin SDK only)',
      passed: /match\s+\/webhook_events\/\{eventId\}\s*\{[\s\S]*?allow read, write:\s*if false;/.test(codeOnly)
    },
    {
      name: 'Prohibición de adminUsername y adminPassword en stores/{storeId}',
      passed:
        codeOnly.includes('hasNoExposedCredentials') &&
        codeOnly.includes("!('adminUsername' in data)") &&
        codeOnly.includes("!('adminPassword' in data)")
    },
    {
      name: 'Inmutabilidad de cuotas, suscripciones y conexión MP para no-SuperAdmins',
      passed:
        codeOnly.includes('quotaFieldsUnchanged()') &&
        codeOnly.includes("'aiMonthlyLimit'") &&
        codeOnly.includes("'aiGenerationsUsed'") &&
        codeOnly.includes("'subscriptionStatus'") &&
        codeOnly.includes("'preapprovalId'") &&
        codeOnly.includes("'mpConnected'")
    },
    {
      name: 'Creación y edición de órdenes bloqueadas en cliente (Admin SDK only)',
      passed: /match\s+\/orders\/\{orderId\}\s*\{[\s\S]*?allow create, update, delete:\s*if false;/.test(codeOnly)
    },
    {
      name: 'Escalación de privilegios en store_owners/{ownerId} bloqueada para usuarios comunes',
      passed: /match\s+\/store_owners\/\{ownerId\}\s*\{[\s\S]*?allow write:\s*if isSuperAdmin\(\);/.test(codeOnly)
    }
  ];

  let allPassed = true;
  console.log('=== Auditoría Automatizada de firestore.rules (SEC-03: Admin SDK Hardening) ===\n');
  for (const check of checks) {
    if (check.passed) {
      console.log(`  [PASS] ${check.name}`);
    } else {
      console.error(`  [FAIL] ${check.name}`);
      allPassed = false;
    }
  }

  if (!allPassed) {
    console.error('\nFalló la validación de seguridad de firestore.rules.');
    process.exit(1);
  }

  console.log('\nTodas las invariantes de seguridad de firestore.rules pasaron correctamente.');
}

verifyRulesFile();