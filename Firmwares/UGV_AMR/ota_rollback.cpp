// Unmanned Ground Vehicle - Autonomous Mobile Robot
// O core Arduino confirma a imagem OTA no boot. Adiar até o controle estar vivo.
// Arquivo .cpp separado evita protótipos com linkage incorreto gerados para .ino.
extern "C" bool verifyRollbackLater(void) {
  return true;
}
