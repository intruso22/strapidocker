function gerarCodigo() {

  const caracteres = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

  let codigo = "G";


  for (let i = 0; i < 8; i++) {

    codigo += caracteres[
      Math.floor(
        Math.random() * caracteres.length
      )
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
        "Código anime gerado:",
        data.codigo
      );


    }


  },



  async beforeUpdate(event) {


    const { data } = event.params;


    delete data.codigo;


  },


  async afterUpdate(event){


    console.log(
      "Anime atualizado:",
      event.result.documentId
    );


  }


};