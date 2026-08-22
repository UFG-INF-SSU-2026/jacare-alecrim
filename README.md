# Alunos
- Lucas Moreira Iglesias (202400421)
- Nicole Liecheski (202302625)
- Líbna Raffaely de Jesus Costa (202302617)
- Victor Gabriel Pacheco Gontijo (202302631)

# Cenário

Quarto particular de enfermaria hospitalar inteligente, envolvendo o monitoramento de indicadores fisiológicos do paciente, temperatura, umidade e odor do ambiente.

## Parte 1 - Compreensão do problema:

1. **Problema e usuários:** O problema que o sistema pretende resolver é a necessidade de monitoramento contínuo das condições clínicas de um paciente e do seu entorno para garantir conforto, recuperação adequada e resposta rápida a emergências hospitalares, mitigando a sobrecarga das equipes de saúde. Os usuários diretos e indiretos incluem o paciente internado, médicos, enfermeiros e a equipe de higienização do hospital. A situação em que será utilizado ocorre em quartos particulares de enfermaria, onde um único paciente necessita de atenção constante e de condições climáticas e de salubridade rigorosamente controladas.

2. **Contexto:** Para que a solução funcione adequadamente, as seguintes informações precisam ser percebidas:
   * **Sobre o usuário (paciente):** Sinais vitais em tempo real (como frequência cardíaca e saturação de oxigênio).
   * **Sobre o ambiente:** Medições de temperatura, umidade relativa do ar e níveis de gases/odores que possam indicar problemas de higiene ou secreções no quarto.
   * **Sobre o sistema:** O estado operacional dos aparelhos (se o ar-condicionado ou umidificador estão ligados) e o status das ocorrências/chamados abertos para a equipe de enfermagem.

3. **Dispositivos e comunicação:** O sistema contará com sensores biométricos (wearables no paciente), sensores de temperatura/umidade e detectores de gases posicionados no quarto. Os atuadores incluirão módulos de controle para ar-condicionado, smart plugs para umidificadores e um painel ou pager de chamada médica. A comunicação poderá ocorrer por Bluetooth Low Energy (BLE) para conectar os wearables do paciente ao gateway do quarto, e MQTT para a comunicação do gateway com os dispositivos atuadores e os servidores centrais do hospital.

4. **Processamento e resposta:** O processamento principal deverá ser executado de forma local (Edge Computing) por meio de um gateway (Raspberry Pi) no próprio quarto, assegurando respostas em tempo real para anomalias, com dados também sendo enviados à nuvem/servidor local para registros no prontuário eletrônico. A resposta produzida consistirá em: atuar automaticamente no controle do ar-condicionado e umidificador para regular o clima do quarto, e acionar imediatamente alarmes ou notificações aos dispositivos da equipe de enfermagem caso ocorra uma piora nos indicadores fisiológicos ou o ambiente exija intervenção de limpeza.

5. **Risco principal:** O principal risco do projeto é a **Confiabilidade e Latência**. Justificativa: Por se tratar de um sistema de saúde crítico, falhas na percepção dos indicadores fisiológicos ou atrasos no processamento para notificar os médicos em situações de emergência (alta latência) podem custar a vida do paciente. Outro compromisso igualmente vital é a **Privacidade e Segurança**, visto que dados fisiológicos são extremamente sensíveis e devem estar protegidos contra acessos não autorizados.

## Parte 2 - Modelagem do sistema:

6. **Sensores, atuadores e gateway:** 
   * **Sensores:** São responsáveis por monitorar a realidade física e o corpo do paciente, transformando a temperatura, o odor e os batimentos cardíacos em dados digitais.
   * **Gateway:** Será utilizado o Raspberry Pi, o qual atua como o "cérebro" intermediário do quarto, recebendo as medições constantes dos sensores, avaliando rapidamente as regras de controle do ambiente e alertando a rede hospitalar apenas com as informações já processadas e filtradas.
   * **Atuadores:** Executam ações físicas a partir das decisões do sistema, seja resfriando/umidificando o quarto, controlando luminosidade, seja enviando sinais luminosos e sonoros (painel de chamada) para o corpo clínico.

7. **Fluxo do sistema:** O caminho da informação acontece da seguinte forma: Fenômeno físico (ex: queda na saturação de oxigênio do paciente) -> Sensor (oxímetro no pulso) -> Comunicação (BLE) -> Gateway (avalia o risco do dado) -> Processamento (algoritmo verifica que a métrica está abaixo do limite seguro) -> Decisão (é necessário intervir urgentemente) -> Resposta/Atuador (sirene ou pager do enfermeiro responsável é acionado).

8. **Classificação:** O sistema pode ser fortemente caracterizado como um **Sistema Ciber-Físico (CPS)**, justificando-se por possuir um *feedback loop* direto, que monitora e atua no mundo físico ajustando o ambiente (ar, umidade) para estabilizar as condições clínicas computadas do paciente. Além disso, também enquadra-se como uma **Aplicação Ubíqua**, pois atua de maneira autônoma, silenciosa e integrada ao pano de fundo do quarto, sem necessitar que o paciente ou a equipe manipulem conscientemente os controles climáticos o tempo todo.

9. **Contexto e adaptação:** Uma alteração de contexto pode ocorrer se houver um aumento repentino de visitantes no quarto particular. O sistema perceberá isso por meio da elevação da temperatura ambiente e alterações nos níveis de odores e CO2. A adaptação que ocorrerá é a regulação autônoma do ar-condicionado para maior potência de refrigeração e ventilação para garantir o conforto do paciente e dos visitantes. Outro exemplo: caso os indicadores fisiológicos mostrem que o paciente adormeceu (contexto de "repouso"), o sistema adapta-se ajustando limites de tolerância ambiental e diminuindo luminosidade para não interromper o sono.