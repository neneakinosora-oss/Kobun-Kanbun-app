// Firebase Web SDK configuration. Firestore access is enforced by firestore.rules.
const config = {
  apiKey: "AIzaSyAl1u11VPKmWe19mtzeB9Hux1zPknt7xXc",
  authDomain: "kotenkanbunapp.firebaseapp.com",
  projectId: "kotenkanbunapp",
  appId: "1:215878523078:web:6cc18f55fa1c449bff5fc7"
};
let loading;
export function firebaseConnection() {
  if (!loading) loading = connect().catch(error => {
    loading = null;
    throw error;
  });
  return loading;
}
async function connect() {
  const [appSdk, authSdk, store] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/12.10.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/12.10.0/firebase-auth.js'),
    import('https://www.gstatic.com/firebasejs/12.10.0/firebase-firestore.js')
  ]);
  const app = appSdk.getApps()[0] || appSdk.initializeApp(config);
  const auth = authSdk.getAuth(app);
  const firestore = store.getFirestore(app);
  await auth.authStateReady();
  const user = () => auth.currentUser && {
    id: 'firebase-' + auth.currentUser.uid,
    name: auth.currentUser.displayName || '学習者'
  };
  return {
    user,
    async login() {
      await authSdk.signInWithPopup(auth, new authSdk.GoogleAuthProvider());
      return user();
    },
    logout: () => authSdk.signOut(auth),
    async sync({owner, events, since}, known) {
      if (user()?.id !== owner) throw Error('401');
      const attempts = store.collection(firestore, 'learners', auth.currentUser.uid, 'attempts');
      const constraints = [
        store.orderBy('savedAt'),
        store.orderBy(store.documentId()),
        ...(since ? [store.startAfter(...since)] : []),
        store.limit(500)
      ];
      // Read server data first. Local events already stored on another device are
      // imported by their ID, including events copied from a guest session twice.
      const page = await store.getDocsFromServer(store.query(attempts, ...constraints));
      const remote = page.docs.map(doc => {
        const { key, at, ok, exam } = doc.data();
        return {id: doc.id, key, at, ok, exam};
      });
      const last = page.docs.at(-1);
      if (page.size < 500 && events.length) {
        const already = new Set(remote.map(e => e.id));
        const batch = store.writeBatch(firestore);
        for (const {id, key, at, ok, exam} of events) {
          if (!already.has(id) && !known.has(id)) {
            batch.set(store.doc(attempts, id), {key, at, ok, exam, savedAt:store.serverTimestamp()});
          }
        }
        await batch.commit();
      }
      return {events:remote, since:last ? [last.get('savedAt'), last.id] : since, more:page.size===500, sent:page.size<500};
    }
  };
}
