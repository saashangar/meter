import { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerCustomOptions,
  SwaggerModule,
} from '@nestjs/swagger';

export function setupSwagger(app: INestApplication) {
  const options = new DocumentBuilder()
    .setTitle('Meter API')
    .setDescription('Usage, cost and invoices per customer and agent')
    .setVersion('1.0')
    .addApiKey({ type: 'apiKey', in: 'header', name: 'x-api-key' }, 'api-key')
    .addApiKey(
      { type: 'apiKey', in: 'header', name: 'x-admin-key' },
      'admin-key',
    )
    .build();

  // operation ids become the generated client's function names
  const document = SwaggerModule.createDocument(app, options, {
    operationIdFactory: (controller: string, method: string) => {
      const name = controller.replace(/Controller$/, '');
      return (
        name[0].toLowerCase() +
        name.slice(1) +
        method[0].toUpperCase() +
        method.slice(1)
      );
    },
  });

  const customOptions: SwaggerCustomOptions = {
    swaggerOptions: {
      persistAuthorization: true,
      defaultModelsExpandDepth: -1,
      docExpansion: 'none',
    },
  };

  SwaggerModule.setup('docs', app, document, customOptions);
}
