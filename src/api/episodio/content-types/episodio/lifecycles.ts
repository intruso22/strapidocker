function gerarCodigo() {

  const caracteres =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";


  let codigo = "G";


  for (let i = 0; i < 8; i++) {

    codigo += caracteres[
      Math.floor(Math.random() * caracteres.length)
    ];

  }


  return codigo;

}



export default {


  async beforeCreate(event) {

    const { data } = event.params;


    if (!data.codigo) {

      data.codigo = gerarCodigo();

      console.log(
        "Código episódio gerado:",
        data.codigo
      );

    }


    if (!data.data) {

      data.data =
        new Date()
          .toISOString()
          .split("T")[0];


      console.log(
        "Data episódio gerada:",
        data.data
      );

    }

  },



  async beforeUpdate(event) {

    const { data } = event.params;


    delete data.codigo;
    delete data.data;

  },



  async beforeDelete(event) {


    const { where } = event.params;


    console.log(
      "ANTES DELETAR EPISODIO:",
      where
    );



    const episodio =
      await strapi
        .documents("api::episodio.episodio")
        .findOne({
          documentId: where.documentId,
          populate: {
            anime: true
          }
        });



    if (!episodio) {
      return;
    }



    if (episodio.anime) {


      event.state = {

        animeDocumentId:
          episodio.anime.documentId

      };


      console.log(
        "Anime guardado:",
        episodio.anime.documentId
      );

    }


  },





  async afterDelete(event) {


    const animeId =
      event.state?.animeDocumentId;



    if (!animeId) {

      console.log(
        "Nenhum anime relacionado"
      );

      return;

    }



    console.log(
      "Recalculando episódios do anime:",
      animeId
    );



    const episodios =
      await strapi
        .documents("api::episodio.episodio")
        .findMany({

          filters: {

            anime: {

              documentId: {

                $eq: animeId

              }

            }

          }

        });



    const total =
      episodios.length;



    console.log(
      "Total real de episódios:",
      total
    );




    await strapi
      .documents("api::anime.anime")
      .update({

        documentId: animeId,


        data: {

          totalEpisodios: total

        }

      });



    console.log(
      "Anime atualizado corretamente:",
      animeId
    );


  }


};