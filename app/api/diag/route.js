export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const info = {
    hasProjectId: !!process.env.FIREBASE_PROJECT_ID,
    hasClientEmail: !!process.env.FIREBASE_CLIENT_EMAIL,
    hasPrivateKey: !!process.env.FIREBASE_PRIVATE_KEY,
    privateKeyLength: process.env.FIREBASE_PRIVATE_KEY?.length ?? 0,
    privateKeyStart: process.env.FIREBASE_PRIVATE_KEY?.slice(0, 27) ?? 'none',
    privateKeyHasRealNewlines: process.env.FIREBASE_PRIVATE_KEY?.includes('\n') ?? false,
    privateKeyHasEscapedNewlines: process.env.FIREBASE_PRIVATE_KEY?.includes('\\n') ?? false,
  };

  let adminTest = 'not_attempted';
  try {
    const { firebaseServices } = await import('../../../lib/campus/firebase-admin.js');
    const { db } = firebaseServices();
    const snap = await db.collection('campus_meta').doc('state').get();
    adminTest = snap.exists ? 'ok_has_data' : 'ok_no_data';
  } catch (e) {
    adminTest = { message: e.message, code: e.code, stack: e.stack };
  }

  return Response.json({ info, adminTest });
}
