# Política de Privacidade — Aetheron OS

**Última atualização:** 1º de novembro de 2026

Esta Política de Privacidade explica como a plataforma **Aetheron OS** ("Plataforma", "nós") trata dados pessoais, em conformidade com a **Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018 — "LGPD")** e, quando aplicável a titulares no Espaço Econômico Europeu, com o **Regulamento (UE) 2016/679 — "GDPR"**.

---

## 1. Controlador e Encarregado (DPO)

- **Controlador:** Aetheron OS, responsável pela Plataforma.
- **Encarregado pelo tratamento de dados (DPO) e suporte:** conradogodoi19@gmail.com

Todas as solicitações relacionadas a dados pessoais devem ser enviadas a esse endereço.

---

## 2. Dados Coletados

### 2.1. Dados de identificação e conta

- **Nome** (quando informado) e **endereço de e-mail**, obtidos no cadastro por meio do **Supabase Auth**;
- quando você usa login social (Google ou Microsoft, se habilitados): nome, e-mail e identificador da conta fornecidos pelo provedor escolhido;
- telefone, apenas se você optar pelo login por SMS;
- senha, armazenada pelo Supabase Auth exclusivamente em formato de hash criptográfico — nós não temos acesso à senha em texto.

### 2.2. Dados financeiros

- Os pagamentos são processados **inteiramente pela Stripe**. **A Plataforma não coleta nem armazena número de cartão, código de segurança ou dados bancários completos.**
- Recebemos da Stripe apenas o necessário para administrar a cobrança: identificadores de cliente, assinatura e pagamento, status, plano, valor, data e, quando aplicável, os últimos dígitos e a bandeira do cartão.

### 2.3. Dados de uso, telemetria e logs

- histórico de requisições de IA (data, tipo de geração, status e duração);
- saldo, consumo e histórico de transações de créditos;
- conteúdo que você envia para processamento: descrições e prompts, configurações de agentes, arquivos de base de conhecimento, projetos gerados e conversas com os assistentes;
- registros técnicos de acesso (endereço IP, data e hora, navegador e páginas acessadas), mantidos por **6 (seis) meses**, conforme o art. 15 do **Marco Civil da Internet (Lei nº 12.965/2014)**.

### 2.4. Dados armazenados apenas no seu navegador

A montagem da bancada de robótica e os modelos CAD (.glb) que você importar ficam no armazenamento local do seu navegador (localStorage/IndexedDB) e **não são enviados aos nossos servidores**. Você pode apagá-los limpando os dados do site no navegador.

### 2.5. Cookies

Usamos apenas **cookies estritamente necessários** para manter sua sessão autenticada com segurança. Não usamos cookies de publicidade ou de rastreamento de terceiros.

### 2.6. Dados que não coletamos

Não tratamos intencionalmente dados pessoais sensíveis (art. 5º, II, da LGPD) nem dados de menores de 18 anos. **Não insira dados pessoais sensíveis ou de terceiros** em prompts e arquivos enviados à Plataforma.

---

## 3. Base Legal e Finalidade do Tratamento

Tratamos dados pessoais com fundamento no **art. 7º da LGPD** (e, quando aplicável, no art. 6º do GDPR):

| Finalidade | Dados | Base legal |
| --- | --- | --- |
| Criar e manter sua conta, autenticar o acesso | Identificação e conta | Execução de contrato (art. 7º, V) |
| Processar suas solicitações de IA e entregar os resultados | Conteúdo enviado, uso | Execução de contrato (art. 7º, V) |
| Controlar créditos, assinaturas e recargas | Uso, dados financeiros limitados | Execução de contrato (art. 7º, V) |
| Emitir comprovantes e cumprir obrigações fiscais e contábeis | Dados financeiros limitados | Cumprimento de obrigação legal (art. 7º, II) |
| Guardar registros de acesso | Logs técnicos | Cumprimento de obrigação legal (art. 7º, II; Marco Civil, art. 15) |
| Prevenir fraude, abuso de créditos e garantir a segurança | Logs, uso | Legítimo interesse (art. 7º, IX) e prevenção à fraude (art. 11, II, "g", quando aplicável) |
| Defender direitos em processos | Dados necessários ao caso | Exercício regular de direitos (art. 7º, VI) |
| Enviar comunicações operacionais (cobrança, segurança, mudanças nos Termos) | E-mail | Execução de contrato (art. 7º, V) |

Não usamos seus dados para publicidade comportamental e **não vendemos dados pessoais**. Não usamos o conteúdo dos seus projetos para treinar modelos de inteligência artificial próprios.

---

## 4. Compartilhamento com Operadores

Compartilhamos dados somente com prestadores que atuam como **operadores**, na medida necessária para prestar o serviço, sob obrigações contratuais de confidencialidade e segurança:

- **Supabase** — autenticação e banco de dados (PostgreSQL);
- **Stripe** — processamento de pagamentos e assinaturas;
- **Vercel** — hospedagem e entrega da aplicação;
- **Provedores de modelos de inteligência artificial** — processam o conteúdo das suas solicitações (prompts e arquivos de contexto) para gerar as respostas, sob contrato que veda o uso desses dados para treinar seus modelos;
- **Provedores de login social** (Google, Microsoft), apenas se você escolher esse método.

Também poderemos compartilhar dados quando exigido por lei, por ordem judicial ou por requisição de autoridade competente.

### 4.1. Transferência internacional

Alguns desses operadores armazenam ou processam dados fora do Brasil, principalmente nos **Estados Unidos**. Essas transferências ocorrem com base no **art. 33 da LGPD**, mediante cláusulas contratuais e garantias de proteção compatíveis com a lei brasileira, e são necessárias para a execução do contrato com você.

---

## 5. Segurança e Armazenamento

5.1. Adotamos medidas técnicas e administrativas para proteger os dados contra acessos não autorizados, perda, alteração ou divulgação, incluindo:

- **criptografia em trânsito** (HTTPS com TLS) em todas as comunicações;
- **criptografia em repouso** do banco de dados e dos backups, fornecida pela infraestrutura do Supabase;
- **Row Level Security (RLS)** no banco de dados: cada usuário só acessa os próprios registros;
- saldo de créditos alterável **somente pelo servidor**, com chave administrativa que nunca é exposta ao navegador;
- chaves de API e segredos mantidos apenas em variáveis de ambiente do servidor;
- verificação de assinatura nos webhooks de pagamento e processamento idempotente (sem cobranças ou créditos duplicados).

5.2. Nenhum sistema é totalmente imune a incidentes. Em caso de incidente de segurança que possa acarretar risco ou dano relevante, comunicaremos os titulares afetados e a **Autoridade Nacional de Proteção de Dados (ANPD)**, nos termos do art. 48 da LGPD.

### 5.3. Retenção

| Dado | Prazo |
| --- | --- |
| Dados da conta e projetos | Enquanto a conta estiver ativa |
| Registros de acesso (logs) | 6 meses (Marco Civil da Internet) |
| Registros de pagamentos e transações | 5 anos (obrigações fiscais e de defesa do consumidor) |
| Demais dados após o encerramento da conta | Excluídos ou anonimizados em até 30 dias |

---

## 6. Direitos do Titular

Nos termos do **art. 18 da LGPD** (e dos arts. 15 a 22 do GDPR, quando aplicáveis), você pode solicitar, a qualquer momento e gratuitamente:

- confirmação da existência de tratamento;
- **acesso** aos seus dados;
- **correção** de dados incompletos, inexatos ou desatualizados;
- anonimização, bloqueio ou eliminação de dados desnecessários, excessivos ou tratados em desconformidade com a lei;
- **portabilidade** dos dados a outro fornecedor, em formato estruturado (**exportação**);
- **eliminação definitiva** dos dados tratados com seu consentimento, quando for o caso, e encerramento da conta;
- informação sobre as entidades com as quais compartilhamos seus dados;
- revisão de decisões tomadas unicamente com base em tratamento automatizado que afetem seus interesses (art. 20);
- oposição a tratamento realizado com fundamento em legítimo interesse, quando houver descumprimento da lei.

### 6.1. Como exercer

Envie um e-mail para **conradogodoi19@gmail.com**, a partir do endereço cadastrado na conta, informando o direito que deseja exercer. Para sua segurança, poderemos confirmar sua identidade antes de atender.

- Confirmação de tratamento e acesso: em até **15 (quinze) dias**, conforme o art. 19 da LGPD.
- Demais solicitações: no menor prazo possível, informando-o caso algum dado precise ser mantido por obrigação legal.

Você também pode apresentar reclamação à **ANPD** (www.gov.br/anpd).

---

## 7. Alterações desta Política

Podemos atualizar esta Política para refletir mudanças legais ou no serviço. Alterações relevantes serão comunicadas por e-mail ou aviso na Plataforma antes de entrarem em vigor. A data da última atualização aparece no início do documento.

---

## 8. Legislação e Foro

Esta Política é regida pela **Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018)**, pelo **Marco Civil da Internet (Lei nº 12.965/2014)**, pelo **Código de Defesa do Consumidor (Lei nº 8.078/1990)** e pelas demais leis da República Federativa do Brasil. Fica eleito o foro do **domicílio do titular** consumidor para dirimir eventuais controvérsias.
