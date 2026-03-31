import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as apigw from 'aws-cdk-lib/aws-apigateway';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as lambdaEventSources from 'aws-cdk-lib/aws-lambda-event-sources';
import * as path from 'path';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';

export class WallStreetAppStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);
    // The code that defines your stack goes here

    // CREATE DYNAMODB TABLES
    const ordersTable = new dynamodb.Table(this, "OrdersTable", {
      partitionKey: { name: "orderId", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY
    });

    const portfolioTable = new dynamodb.Table(this, "PortfolioTable", {
      partitionKey: { name: "userId", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "symbol", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY
    });

    const orderEventsTable = new dynamodb.Table(this, "OrderEventsTable", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY
    })

    // CREATE SQS QUEUES
    const ordersQueue = new sqs.Queue(this, "OrdersQueue", {
      visibilityTimeout: cdk.Duration.seconds(30)
    })

    // CREATE LAMBDA FUNCTIONS
    const createOrderFn = new lambda.Function(this, "CreateOrderFn", {
      runtime: lambda.Runtime.NODEJS_24_X,
      handler: "index.handler",
      code: lambda.Code.fromAsset(path.join(__dirname,"services/create-order")),
      environment: {
        ORDERS_TABLE_NAME: ordersTable.tableName,
        QUEUE_URL: ordersQueue.queueUrl
      }
    });

    const processOrderFn = new lambda.Function(this, "ProcessOrderFn", {
      runtime: lambda.Runtime.NODEJS_24_X,
      handler: "index.handler",
      code: lambda.Code.fromAsset(path.join(__dirname,"services/process-order")),
      environment: {
        ORDERS_TABLE_NAME: ordersTable.tableName,
        PORTFOLIO_TABLE_NAME: portfolioTable.tableName
      }
    });

    processOrderFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['events:PutEvents'],
        resources: ['*'],
      })
    );

    const auditOrderEventFn = new lambda.Function(this, 'AuditOrderEventFn', {
      runtime: lambda.Runtime.NODEJS_24_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, 'services/audit-order-event')),
      environment: {
        ORDER_EVENTS_TABLE_NAME: orderEventsTable.tableName
      }
    })

    // PERMISSIONS
    ordersTable.grantReadWriteData(createOrderFn);
    ordersTable.grantReadWriteData(processOrderFn);
    portfolioTable.grantReadWriteData(processOrderFn);
    ordersQueue.grantSendMessages(createOrderFn);
    ordersQueue.grantConsumeMessages(processOrderFn);
    orderEventsTable.grantReadWriteData(auditOrderEventFn);

    // SQS -> LAMBDA EVENT SOURCE
    processOrderFn.addEventSource(
      new lambdaEventSources.SqsEventSource(ordersQueue, {batchSize: 1})
    )

    // EVENT RULE
    const orderEventsRule = new events.Rule(this, "OrderEventsRule", {
      eventPattern: {
        source: ["wallstreet.orders"],
        detailType: ["ORDER_PROCESSING", "ORDER_COMPLETED", "ORDER_FAILED"]
      }
    });

    orderEventsRule.addTarget(new targets.LambdaFunction(auditOrderEventFn));

    // CREATE API GATEWAY
    const api = new apigw.RestApi(this, "WallStreetApi", { restApiName: "WallStreetApi" });
    const orders =api.root.addResource("orders");

    orders.addMethod('POST', new apigw.LambdaIntegration(createOrderFn));

    //OUTPUTS
    new cdk.CfnOutput(this, 'ApiUrl', {
      value: api.url
    });

    new cdk.CfnOutput(this, 'OrdersEndpoint', {
      value: `${api.url}/orders`
    })
  }
}
