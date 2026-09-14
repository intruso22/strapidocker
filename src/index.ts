import episodioLifecycle from './lifecycles/episodio';
import userLifecycle from './lifecycles/user';
import listaLifecycle from './lifecycles/lista';

export default {
  register({ strapi }) {
    episodioLifecycle({ strapi });
    userLifecycle({ strapi });
    listaLifecycle({ strapi });
  },

  bootstrap() {},
};
