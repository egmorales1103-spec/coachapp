const OTHER_SPACE_DETAIL =
  'Quedaron de una sesión anterior en este dispositivo y son de otro espacio: el de otra persona o uno que tu coach ya retiró. No se van a enviar desde este espacio.';

const DELETION_DETAIL =
  'Uno es un pedido de borrar datos que quedó sin confirmar. Si el coach ya retiró ese acceso, lo que había en internet se borró con el retiro y no hace falta pedirlo de nuevo. Si no lo retiró, pedíselo directamente.';

export const unmatchedRecordsDetail = (hasDeletionRequest: boolean): string =>
  hasDeletionRequest ? `${OTHER_SPACE_DETAIL} ${DELETION_DETAIL}` : OTHER_SPACE_DETAIL;
